/**
 * The computer player and simulator owe the same heavy Gauss recoil roll as a
 * player's battle (MegaMek 48fcb2f64a1b HGRHandler.java:76-99).
 */
import { describe, expect, it } from '@jest/globals';

import {
  GameEventType,
  MovementType,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';

import {
  ScriptedAttackAI,
  buildScenario,
  createAC20,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

function recoilRolls(movementThisTurn: MovementType) {
  const weapon = { ...createAC20('hgr'), name: 'Heavy Gauss Rifle' };
  const scenario = buildScenario({
    attackerWeapons: [weapon],
    targetPosition: { q: 7, r: 0 },
    attackerStateOverride: { movementThisTurn, tonnage: 90 },
  });
  const { events } = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedAttackAI('hgr'),
  });
  return events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map(({ payload }) => payload as IPSRTriggeredPayload)
    .filter(({ unitId }) => unitId === 'player-1');
}

describe('a simulated heavy Gauss shot', () => {
  it('asks for a roll from an assault Mech that walked', () => {
    expect(recoilRolls(MovementType.Walk)).toEqual([
      expect.objectContaining({
        reasonCode: 'heavy_gauss_recoil',
        additionalModifier: -1,
      }),
    ]);
  });

  it('asks nothing of one that stood still', () => {
    expect(recoilRolls(MovementType.Stationary)).toEqual([]);
  });
});
