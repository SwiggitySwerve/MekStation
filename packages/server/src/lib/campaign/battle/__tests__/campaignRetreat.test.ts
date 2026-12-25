/** The computer withdraws its crippled units in a campaign battle. */
import { findBattle } from '@/__tests__/helpers/findBattle';
import { GameEventType, GamePhase, GameStatus } from '@/types/gameplay';
import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { entryAt } from '@/utils/indexed';

import type { ICampaignBattle } from '../campaignBattle';

import {
  chooseCampaignAction,
  stepCampaignAutomation,
} from '../campaignAutomation';
import { playerId } from './campaignBattleFixture';
import {
  battleOf,
  jammedGunBattle,
  jammedTankBattle,
} from './systemOrders.test-helpers';

const COLOSSUS = 'battlemechs/4-clan-invasion/standard/Colossus CLS-5S';

it('orders a crippled unit to withdraw once, and the unit leaves the map in peace', async () => {
  const left = ({ session }: ICampaignBattle) =>
    session.events.some(({ type }) => type === GameEventType.UnitRetreated);
  const battle = await findBattle({
    needs: 'a crippled unit that reaches its edge',
    firstSeed: 1,
    seeds: 40,
    play: (seed) => {
      let live = battleOf(COLOSSUS, COLOSSUS, seed);
      while (
        live.session.currentState.status === GameStatus.Active &&
        !left(live)
      ) {
        const order = chooseCampaignAction(live);
        if (order.kind === 'Withdraw')
          expect(
            isUnitCrippled(
              entryAt(live.session.currentState.units, order.unitId),
            ),
          ).toBe(true);
        live = stepCampaignAutomation(live);
        // It goes in peace: nothing hit it since the order.
        if (
          order.kind === 'Withdraw' &&
          live.session.currentState.phase !== GamePhase.Movement
        )
          expect(chooseCampaignAction(live).kind).toBe('Pass');
      }
      return live;
    },
    fits: left,
  });
  const orders = battle.commands.flatMap(({ action }) =>
    action.kind === 'Withdraw' ? [action.unitId] : [],
  );
  expect(orders.length).toBeGreaterThan(0);
  expect(new Set(orders).size).toBe(orders.length);
});

it('gives up a withdrawing unit that cannot move', async () => {
  const battle = await findBattle({
    needs: 'a crippled unit that cannot move',
    firstSeed: 1,
    seeds: 60,
    play: (seed) => {
      let live = battleOf(COLOSSUS, COLOSSUS, seed);
      while (
        live.session.currentState.status === GameStatus.Active &&
        live.commands.at(-1)?.action.kind !== 'Eject'
      )
        live = stepCampaignAutomation(live);
      return live;
    },
    fits: ({ commands }) => commands.at(-1)?.action.kind === 'Eject',
  });
  const order = battle.commands.at(-1)!.action;
  if (order.kind !== 'Eject') throw new Error('No ejection');
  const unit = entryAt(battle.session.currentState.units, order.unitId);
  expect(unit.hasEjected).toBe(true);
  expect(unit.isRetreating || unit.isWithdrawing).toBe(true);
});

/** The battle with the player's unit on its way out. */
function leaving(battle: ICampaignBattle): ICampaignBattle {
  const { currentState, events } = battle.session;
  const posed = {
    ...currentState,
    units: {
      ...currentState.units,
      [playerId]: {
        ...entryAt(currentState.units, playerId),
        isRetreating: true,
        retreatTargetEdge: 'north' as const,
      },
    },
  };
  stampFoldRevision(posed, events);
  return { ...battle, session: { ...battle.session, currentState: posed } };
}

it('clears a jam with a unit that holds its fire', async () => {
  const [gun, weaponId] = await jammedGunBattle();
  expect(chooseCampaignAction(leaving(gun))).toEqual({
    kind: 'ClearWeaponJam',
    unitId: playerId,
    weaponId,
  });
  expect(chooseCampaignAction(leaving(await jammedTankBattle()))).toEqual({
    kind: 'ClearTurretJam',
    unitId: playerId,
  });
});
