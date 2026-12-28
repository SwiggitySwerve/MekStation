/**
 * Complete domain registry composition contract (replay-safety PR 11).
 *
 * Pins: the fixtures cover exactly the canonical set; every registration is
 * a single v1 schema that takes its fixture; incomplete device notes and
 * missing, extra or duplicated registrations are refused.
 */

import { VALID_REPLAY_BASELINE_EVENT_PAYLOADS } from '../__fixtures__/ReplayBaselineDomainRegistry.fixture';
import {
  REPLAY_BASELINE_CANONICAL_EVENT_TYPES,
  REPLAY_BASELINE_DOMAIN_SCHEMA_PACK,
  ReplayBaselineCompletenessError,
  assertReplayBaselineDomainCompleteness,
  createReplayBaselineDomainRegistry,
} from '../ReplayBaselineDomainRegistry';

/** The completeness error the guard throws for a pack; null when it passes. */
function completenessErrorFor(
  pack: Parameters<typeof assertReplayBaselineDomainCompleteness>[0],
): ReplayBaselineCompletenessError | null {
  try {
    assertReplayBaselineDomainCompleteness(pack);
  } catch (error) {
    if (error instanceof ReplayBaselineCompletenessError) return error;
    throw error;
  }
  return null;
}

describe('complete replay baseline domain registry', () => {
  const registry = createReplayBaselineDomainRegistry();

  it('has every registration at baseline target v1 with exactly one schema and no transitions', () => {
    const offenders = REPLAY_BASELINE_DOMAIN_SCHEMA_PACK.filter(
      (registration) =>
        registration.targetSchemaVersion !== 1 ||
        registration.schemas.length !== 1 ||
        registration.schemas[0]?.schemaVersion !== 1 ||
        registration.transitions.length !== 0,
    ).map((registration) => registration.eventType);
    expect(offenders).toEqual([]);
  });

  it('ships a valid fixture for exactly the canonical discriminant set', () => {
    expect(Object.keys(VALID_REPLAY_BASELINE_EVENT_PAYLOADS).sort()).toEqual(
      [...REPLAY_BASELINE_CANONICAL_EVENT_TYPES].sort(),
    );
  });

  it.each([...REPLAY_BASELINE_CANONICAL_EVENT_TYPES])(
    '%s reaches its single current target from baseline v1',
    (eventType) => {
      const fixture = VALID_REPLAY_BASELINE_EVENT_PAYLOADS[eventType];
      const upcast = registry.upcast(eventType, 1, fixture);
      expect(upcast.eventType).toBe(eventType);
      expect(upcast.schemaVersion).toBe(1);
      expect(upcast.payload).toEqual(fixture);
      expect(Object.isFrozen(upcast.payload)).toBe(true);
    },
  );

  it.each([
    {},
    { displayName: '' },
    { displayName: 'Bea', deviceId: 'private' },
  ])('rejects incomplete or identifying device notes (%j)', (payload) => {
    expect(() => registry.upcast('player_device_changed', 1, payload)).toThrow(
      expect.objectContaining({ code: 'invalid-payload' }),
    );
  });

  it('completeness guard rejects a composition missing a discriminant', () => {
    const partial = REPLAY_BASELINE_DOMAIN_SCHEMA_PACK.filter(
      (registration) => registration.eventType !== 'physical_attack_locked',
    );
    const evidence = completenessErrorFor(partial);
    expect(evidence?.missing).toEqual(['physical_attack_locked']);
    expect(evidence?.extra).toEqual([]);
    expect(evidence?.duplicated).toEqual([]);
  });

  it('completeness guard rejects extra and duplicated registrations', () => {
    const first = REPLAY_BASELINE_DOMAIN_SCHEMA_PACK[0];
    if (!first) throw new Error('composed pack is empty');
    const withDuplicate = [...REPLAY_BASELINE_DOMAIN_SCHEMA_PACK, first];
    const duplicateEvidence = completenessErrorFor(withDuplicate);
    expect(duplicateEvidence?.duplicated).toEqual([first.eventType]);
    expect(duplicateEvidence?.missing).toEqual([]);
    expect(duplicateEvidence?.extra).toEqual([]);

    const withExtra = [
      ...REPLAY_BASELINE_DOMAIN_SCHEMA_PACK,
      { ...first, eventType: 'warp_drive_engaged' },
    ];
    const evidence = completenessErrorFor(withExtra);
    expect(evidence?.extra).toEqual(['warp_drive_engaged']);
  });
});
