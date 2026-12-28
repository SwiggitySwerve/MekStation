/**
 * Salvage recovery built from a real combat outcome's session damage.
 */
import { describe, it, expect } from '@jest/globals';

import {
  buildCompletedSession,
  injectKillEvents,
} from '@/lib/battle-session/outcome/__tests__/combatOutcome.fixtures.test-helpers';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import { aggregateSalvageCandidates } from '@/lib/campaign/salvage/salvageEngine';
import { validateSalvageUnitRecovery } from '@/lib/campaign/salvage/salvageUnitRecovery';

describe('outcome salvage provenance', () => {
  it('carries real session damage into a recovery that requires canonical confirmation', () => {
    const session = injectKillEvents(
      buildCompletedSession(),
      'attacker',
      'target',
      50,
      true,
    );
    const outcome = deriveCombatOutcome(session, {
      capturedAt: '2026-11-07T00:00:00Z',
    });
    const candidate = aggregateSalvageCandidates(outcome).candidates.find(
      (candidate) => candidate.source === 'unit',
    );
    expect(candidate?.unitId).toBe('target');
    expect(candidate?.recovery).toMatchObject({
      unitRef: 'mad-3r',
      combatState: {
        combatReady: false,
        currentStructurePerLocation: { center_torso: 0 },
      },
    });
    expect(validateSalvageUnitRecovery(candidate).kind).toBe('refused');
    expect(validateSalvageUnitRecovery(candidate, 'mad-3r')).toMatchObject({
      kind: 'ready',
      recovery: { unitSource: 'canonical' },
    });
  });

  it('grades a wreck by the share of its structure the battle took', () => {
    const opening = {
      center_torso: 23,
      left_torso: 16,
      right_torso: 16,
      left_arm: 12,
      right_arm: 12,
      left_leg: 16,
      right_leg: 16,
      head: 3,
    };
    // 46 of the 114 points are gone, and no location is empty.
    const left = {
      center_torso: 13,
      left_torso: 10,
      right_torso: 10,
      left_arm: 6,
      right_arm: 6,
      left_leg: 10,
      right_leg: 10,
      head: 3,
    };
    const session = buildCompletedSession();
    const { units } = session.currentState;
    const outcome = deriveCombatOutcome({
      ...session,
      units: session.units.map((unit) =>
        unit.id === 'target' ? { ...unit, structureByLocation: opening } : unit,
      ),
      currentState: {
        ...session.currentState,
        units: { ...units, target: { ...units.target, structure: left } },
      },
    });

    expect(aggregateSalvageCandidates(outcome).candidates).toContainEqual(
      expect.objectContaining({
        unitId: 'target',
        damageLevel: 'moderate',
        recoveryPercentage: 0.5,
      }),
    );
  });

  it('records the weight of the wreck a part came off', () => {
    const outcome = deriveCombatOutcome(
      injectKillEvents(buildCompletedSession(), 'attacker', 'target', 50, true),
      { capturedAt: '2026-11-07T00:00:00Z' },
    );
    const parts = aggregateSalvageCandidates(
      {
        ...outcome,
        unitDeltas: outcome.unitDeltas.map((delta) => ({
          ...delta,
          destroyedComponents: ['Hand Actuator'],
        })),
      },
      { lookup: () => ({ designation: 'Marauder', tonnage: 75 }) },
    ).candidates.filter((candidate) => candidate.source === 'part');
    expect(parts).toMatchObject([
      { designation: 'Hand Actuator', unitTonnage: 75 },
    ]);
  });
});
