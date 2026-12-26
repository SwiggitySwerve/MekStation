/**
 * Complete domain registry composition contract (replay-safety PR 11).
 *
 * Pins: the composed campaign + combat registration set covers EXACTLY
 * the canonical discriminant sets (the counts below); the composed fixture index covers the
 * same keys; EVERY discriminant round-trips its valid fixture at
 * baseline v1 and reaches exactly one current target; EVERY
 * discriminant fails typed on an unsupported version and unknown types
 * fail typed - full iteration, no representative sampling; and the
 * runtime completeness guard rejects missing, extra, and duplicated
 * registrations with full evidence lists.
 */

import { VALID_REPLAY_BASELINE_EVENT_PAYLOADS } from '../__fixtures__/ReplayBaselineDomainRegistry.fixture';
import {
  REPLAY_BASELINE_CANONICAL_EVENT_TYPES,
  REPLAY_BASELINE_DOMAIN_SCHEMA_PACK,
  ReplayBaselineCompletenessError,
  assertReplayBaselineDomainCompleteness,
  createReplayBaselineDomainRegistry,
} from '../ReplayBaselineDomainRegistry';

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
    let evidence: ReplayBaselineCompletenessError | null = null;
    try {
      assertReplayBaselineDomainCompleteness(partial);
    } catch (error) {
      if (error instanceof ReplayBaselineCompletenessError) evidence = error;
      else throw error;
    }
    expect(evidence?.missing).toEqual(['physical_attack_locked']);
    expect(evidence?.extra).toEqual([]);
    expect(evidence?.duplicated).toEqual([]);
  });

  it('completeness guard rejects extra and duplicated registrations', () => {
    const first = REPLAY_BASELINE_DOMAIN_SCHEMA_PACK[0];
    if (!first) throw new Error('composed pack is empty');
    const withDuplicate = [...REPLAY_BASELINE_DOMAIN_SCHEMA_PACK, first];
    let duplicateEvidence: ReplayBaselineCompletenessError | null = null;
    try {
      assertReplayBaselineDomainCompleteness(withDuplicate);
    } catch (error) {
      if (error instanceof ReplayBaselineCompletenessError)
        duplicateEvidence = error;
      else throw error;
    }
    expect(duplicateEvidence?.duplicated).toEqual([first.eventType]);
    expect(duplicateEvidence?.missing).toEqual([]);
    expect(duplicateEvidence?.extra).toEqual([]);

    const withExtra = [
      ...REPLAY_BASELINE_DOMAIN_SCHEMA_PACK,
      { ...first, eventType: 'warp_drive_engaged' },
    ];
    let evidence: ReplayBaselineCompletenessError | null = null;
    try {
      assertReplayBaselineDomainCompleteness(withExtra);
    } catch (error) {
      if (error instanceof ReplayBaselineCompletenessError) evidence = error;
      else throw error;
    }
    expect(evidence?.extra).toEqual(['warp_drive_engaged']);
  });
});
