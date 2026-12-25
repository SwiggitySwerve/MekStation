/**
 * Combat vehicle/represented-system-state baseline schema pack contract
 * (replay-safety PR 9A).
 *
 * Pins: the pack is frozen and every variant refuses a
 * missing/extra/ill-typed mutation matrix; the stored auto-shutdown form
 * is accepted.
 *
 * Valid fixtures are checked for every pack in
 * ReplayBaselineDomainRegistry.test.ts, unknown types and versions in
 * ReplaySchemaRegistry.test.ts; the runtime import boundary in
 * ReplayDependencyBoundary.test.ts.
 */

import { VALID_COMBAT_VEHICLE_EVENT_PAYLOADS } from '../__fixtures__/CombatVehicleBaselineSchemaPack.fixture';
import {
  COMBAT_VEHICLE_BASELINE_SCHEMA_PACK,
  COMBAT_VEHICLE_EVENT_TYPES,
} from '../CombatVehicleBaselineSchemaPack';
import {
  ReplaySchemaRegistry,
  UnsupportedReplayHistoryError,
} from '../ReplaySchemaRegistry';

type MutablePayload = Record<string, unknown>;

const clone = (value: unknown): MutablePayload =>
  JSON.parse(JSON.stringify(value)) as MutablePayload;

/**
 * Per-variant mutation matrix: one missing required field, one extra
 * field, one ill-typed field.
 */
const MUTATIONS: Readonly<
  Record<string, readonly ((payload: MutablePayload) => void)[]>
> = {
  shutdown_check: [
    (p) => delete p['shutdownOccurred'],
    (p) => (p['coolantFlush'] = true),
    (p) => (p['roll'] = 'eight'),
  ],
  startup_attempt: [
    (p) => delete p['success'],
    (p) => (p['retriesRemaining'] = 1),
    (p) => (p['targetNumber'] = 'four'),
  ],
  neural_interface_state_changed: [
    (p) => delete p['reason'],
    (p) => (p['painFeedback'] = true),
    (p) => (p['reason'] = 'ecm_burst'),
  ],
  motive_damaged: [
    (p) => delete p['severity'],
    (p) => (p['trackThrown'] = true),
    (p) => (p['severity'] = 'catastrophic'),
  ],
  motive_penalty_applied: [
    (p) => delete p['newFlankMP'],
    (p) => (p['newJumpMP'] = 0),
    (p) => (p['newCruiseMP'] = 'three'),
  ],
  vehicle_immobilized: [
    (p) => delete p['cause'],
    (p) => (p['recoverable'] = false),
    (p) => (p['cause'] = 'stuck_in_mud'),
  ],
  turret_locked: [
    (p) => delete p['secondary'],
    (p) => (p['arc'] = 'front'),
    (p) => (p['secondary'] = 'no'),
  ],
  vehicle_crew_stunned: [
    (p) => delete p['phasesStunned'],
    (p) => (p['unexpected'] = true),
    (p) => (p['phasesStunned'] = 'two'),
  ],
  vtol_crash_check: [
    (p) => delete p['altitude'],
    (p) => (p['crashed'] = true),
    (p) => (p['fallDamage'] = 'thirty'),
  ],
};

describe('combat vehicle/system-state baseline schema pack', () => {
  const registry = new ReplaySchemaRegistry({
    events: COMBAT_VEHICLE_BASELINE_SCHEMA_PACK,
  });

  it('registers a frozen pack', () => {
    expect(Object.isFrozen(COMBAT_VEHICLE_BASELINE_SCHEMA_PACK)).toBe(true);
  });

  it.each(COMBAT_VEHICLE_EVENT_TYPES)(
    '%s rejects its missing/extra/ill-typed mutation matrix',
    (eventType) => {
      const mutations = MUTATIONS[eventType];
      expect(mutations).toHaveLength(3);
      for (const mutate of mutations) {
        const payload = clone(VALID_COMBAT_VEHICLE_EVENT_PAYLOADS[eventType]);
        mutate(payload);
        let code: string | null = null;
        try {
          registry.upcast(eventType, 1, payload);
        } catch (error) {
          if (error instanceof UnsupportedReplayHistoryError) code = error.code;
          else throw error;
        }
        expect(code).toBe('invalid-payload');
      }
    },
  );

  it('accepts the stored auto-shutdown form (targetNumber null)', () => {
    const payload = {
      unitId: 'atlas-as7-d',
      heatLevel: 35,
      targetNumber: null,
      roll: 0,
      shutdownOccurred: true,
    };
    const upcast = registry.upcast('shutdown_check', 1, payload);
    expect(upcast.payload).toEqual(payload);
  });
});
