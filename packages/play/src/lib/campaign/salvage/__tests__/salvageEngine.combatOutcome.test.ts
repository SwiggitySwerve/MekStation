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
