/**
 * The computer player and simulator resolve armor-piercing rounds as a
 * player's battle does (MegaMek 48fcb2f64a1b TWRulesAmmo.java:50-88).
 */
import { describe, expect, it } from '@jest/globals';

import {
  GameEventType,
  type IAttackDeclaredPayload,
  type IAmmoSlotState,
} from '@/types/gameplay';

import {
  ScriptedAttackAI,
  SequenceRandom,
  buildScenario,
  createAC20,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

/** Attack 12, location 7 (center torso), critical roll 12, then the slot. */
function fire(munition?: IAmmoSlotState['munition']) {
  const bin: IAmmoSlotState = {
    binId: 'bin',
    weaponType: 'ac-20',
    location: 'right_torso',
    remainingRounds: 5,
    maxRounds: 5,
    isExplosive: true,
    ...(munition && { munition }),
  };
  const scenario = buildScenario({
    attackerWeapons: [
      { ...createAC20('gun'), name: 'AC/20', ammoWeaponType: 'ac-20' },
    ],
    attackerStateOverride: { ammoState: { bin } },
  });
  const { events } = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedAttackAI('gun'),
    random: new SequenceRandom([6, 6, 3, 4, 6, 6, 1, 1]),
  });
  const declared = events.find(
    ({ type }) => type === GameEventType.AttackDeclared,
  )!.payload as IAttackDeclaredPayload;
  return {
    toHit: declared.toHitNumber!,
    criticals: events.filter(
      ({ type }) => type === GameEventType.CriticalHitResolved,
    ),
  };
}

describe('a simulated armor-piercing shot', () => {
  it('is one harder to hit with and rolls for a critical', () => {
    const standard = fire();
    const piercing = fire('armor-piercing');
    expect(piercing.toHit - standard.toHit).toBe(1);
    expect(standard.criticals).toHaveLength(0);
    expect(piercing.criticals.length).toBeGreaterThan(0);
  });
});
