/** The computer withdraws its crippled units in a campaign battle. */
import { findBattle } from '@/__tests__/helpers/findBattle';
import { GameEventType, GamePhase, GameStatus } from '@/types/gameplay';
import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';
import { entryAt } from '@/utils/indexed';

import type { ICampaignBattle } from '../campaignBattle';

import {
  chooseCampaignAction,
  stepCampaignAutomation,
} from '../campaignAutomation';
import { battleOf } from './systemOrders.test-helpers';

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
