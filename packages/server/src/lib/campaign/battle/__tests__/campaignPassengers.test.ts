/**
 * Infantry inside a vehicle in a campaign battle: the computer lets it out near
 * an enemy, and what became of it aboard is in the result.
 */
import { expect, it } from '@jest/globals';

import { findBattle } from '@/__tests__/helpers/findBattle';
import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import { GameEventType } from '@/types/gameplay';

import type { ICampaignBattle } from '../campaignBattle';

import platoon from '../../../../../../../public/data/units/infantry/clan-foot-point-rifle.json';
import apc from '../../../../../../../public/data/units/vehicles/Heavy Tracked APC (LRM).json';
import {
  playCampaignBattle,
  stepCampaignAutomation,
} from '../campaignAutomation';
import { open, riderId } from './campaignBattleFixture';
import { recoverNewBattle } from './replayCampaignBattle';

const battle = (seed: number) =>
  open({
    seed,
    sequencedTurns: true,
    opponentDesign: apc,
    riderDesign: platoon,
  });

const has = ({ session }: ICampaignBattle, type: GameEventType) =>
  session.events.some((event) => event.type === type);

const riderOf = ({ session }: ICampaignBattle) =>
  deriveUnitCombatDeltas(session).find(({ unitId }) => unitId === riderId);

const played = (seed: number) => playCampaignBattle(battle(seed));

it('lets the platoon out by an order of its vehicle', async () => {
  const end = await findBattle({
    needs: 'a platoon that gets off',
    firstSeed: 2,
    play: played,
    fits: (one) => has(one, GameEventType.UnitGotOff),
  });
  const orders = end.commands.flatMap(({ action }) =>
    action.kind === 'Move' && action.cargo ? [action.cargo] : [],
  );
  expect(orders).toEqual([{ kind: 'unload', unitIds: [riderId] }]);
  expect(recoverNewBattle(end).session.currentState).toEqual(
    end.session.currentState,
  );
});

it('brings a platoon home that is still aboard at the end', () => {
  const one = stepCampaignAutomation(battle(1));
  expect(one.session.currentState.passengers).toHaveProperty([riderId]);
  expect(riderOf(one)).toMatchObject({
    destroyed: false,
    finalStatus: UnitFinalStatus.Intact,
    pilotState: { killed: false },
  });
  expect(riderOf(one)).not.toHaveProperty('neverArrived');
  expect(
    Object.values(riderOf(one)!.internalsRemaining).some((left) => left > 0),
  ).toBe(true);
});

it('counts a platoon as lost that dies in the wreck', async () => {
  const end = await findBattle({
    needs: 'a platoon lost aboard',
    firstSeed: 1,
    play: played,
    fits: (one) =>
      riderOf(one)!.destroyed && !has(one, GameEventType.UnitGotOff),
  });
  const { finalStatus, armorRemaining, internalsRemaining } = riderOf(end)!;
  expect(finalStatus).toBe(UnitFinalStatus.Destroyed);
  // A campaign writes a platoon off with its last trooper (`frameLost`).
  expect(internalsRemaining).toEqual({ platoon: 0 });
  expect(armorRemaining).toEqual({ platoon: 0 });
});
