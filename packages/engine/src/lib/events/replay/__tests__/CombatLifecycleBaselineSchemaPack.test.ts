/**
 * Combat lifecycle baseline schema pack contract (replay-safety PR 4).
 *
 * Pins: the pack is frozen and every variant refuses a
 * missing/extra/ill-typed mutation matrix, several mutations target the
 * deep `game_created` nested surface (unit init blocks, terrain, C3,
 * minefields) on purpose; the producer-rules version and Quick Game
 * metadata bounds; and the parser identity of the stamp.
 *
 * Valid fixtures are checked for every pack in
 * ReplayBaselineDomainRegistry.test.ts, unknown types and versions in
 * ReplaySchemaRegistry.test.ts; the runtime import boundary in
 * ReplayDependencyBoundary.test.ts.
 */

import { VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS } from '../__fixtures__/CombatLifecycleBaselineSchemaPack.fixture';
import {
  COMBAT_LIFECYCLE_BASELINE_SCHEMA_PACK,
  COMBAT_LIFECYCLE_EVENT_TYPES,
} from '../CombatLifecycleBaselineSchemaPack';
import {
  ReplaySchemaRegistry,
  UnsupportedReplayHistoryError,
} from '../ReplaySchemaRegistry';

type MutablePayload = Record<string, unknown>;

const clone = (value: unknown): MutablePayload =>
  JSON.parse(JSON.stringify(value)) as MutablePayload;

/**
 * Per-variant mutation matrix: one missing required field, one extra
 * field, one ill-typed field — the game_created mutations reach into the
 * nested unit/terrain/minefield shapes deliberately.
 */
const MUTATIONS: Readonly<
  Record<string, readonly ((payload: MutablePayload) => void)[]>
> = {
  game_created: [
    (p) => {
      const units = p['units'] as MutablePayload[];
      delete (units[3]['infantryInit'] as MutablePayload)['platoonStrength'];
    },
    (p) => {
      const units = p['units'] as MutablePayload[];
      const armor = (units[1]['vehicleInit'] as MutablePayload)[
        'armor'
      ] as MutablePayload;
      armor['Sponson Bay'] = 10;
    },
    (p) => {
      const minefields = p['minefields'] as MutablePayload;
      (minefields['4,4'] as MutablePayload)['damagePerLeg'] = 'six';
    },
  ],
  game_started: [
    (p) => delete p['firstSide'],
    (p) => (p['unexpected'] = true),
    (p) => (p['firstSide'] = 'observer'),
  ],
  game_ended: [
    (p) => delete p['winner'],
    (p) => (p['mvp'] = 'player-1'),
    (p) => (p['reason'] = 'rage_quit'),
  ],
  turn_started: [
    (p) => (p['turn'] = 3),
    (p) => (p['_type'] = 'turn_ended'),
    (p) => (p['_type'] = 7),
  ],
  turn_ended: [
    (p) => (p['turn'] = 3),
    (p) => (p['_type'] = 'turn_started'),
    (p) => (p['_type'] = false),
  ],
  phase_changed: [
    (p) => delete p['toPhase'],
    (p) => (p['unexpected'] = true),
    (p) => (p['fromPhase'] = 'deployment'),
  ],
  initiative_rolled: [
    (p) => delete p['movesFirst'],
    (p) => (p['rerolled'] = true),
    (p) => (p['rolls'] = ['2', '2']),
  ],
  initiative_order_set: [
    (p) => delete p['secondMover'],
    (p) => (p['thirdMover'] = 'player'),
    (p) => (p['winner'] = 3),
  ],
};

describe('combat lifecycle baseline schema pack', () => {
  const registry = new ReplaySchemaRegistry({
    events: COMBAT_LIFECYCLE_BASELINE_SCHEMA_PACK,
  });

  it.each([undefined, 1, 2])(
    'accepts retained/new producer-rules version %s without backfill',
    (version) => {
      const payload = {
        ...clone(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
        ...(version === undefined ? {} : { replayFidelityVersion: version }),
      };
      expect(registry.upcast('game_created', 1, payload).payload).toEqual(
        payload,
      );
    },
  );

  it.each([null, 0, -1, 1.5, '2', false, 3, 99])(
    'rejects invalid/future producer-rules version %s',
    (replayFidelityVersion) => {
      expect(() =>
        registry.upcast('game_created', 1, {
          ...clone(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
          replayFidelityVersion,
        }),
      ).toThrow(UnsupportedReplayHistoryError);
    },
  );

  it('revises the parser identity specifically for the stamp', () => {
    expect(
      COMBAT_LIFECYCLE_BASELINE_SCHEMA_PACK.find(
        (entry) => entry.eventType === 'game_created',
      )?.schemas[0].schemaId,
    ).toBe(
      'combat.game_created.v1.custom-construction-1.quick-meta-1.native-snapshots-1.native-dni-transport-1.replay-fidelity-1.direct-resolution-1.searchlights-1.whole-torso-loss-1.melee-damage-once-1.start-hex-1',
    );
  });

  it('registers a frozen pack', () => {
    expect(Object.isFrozen(COMBAT_LIFECYCLE_BASELINE_SCHEMA_PACK)).toBe(true);
  });

  it.each(COMBAT_LIFECYCLE_EVENT_TYPES)(
    '%s rejects its missing/extra/ill-typed mutation matrix',
    (eventType) => {
      const mutations = MUTATIONS[eventType];
      expect(mutations).toHaveLength(3);
      for (const mutate of mutations) {
        const payload = clone(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS[eventType]);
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

  it.each([0, 3909, 3909.5])(
    'accepts the finite recorded Quick Game BV %s',
    (bvTotal) => {
      const payload = {
        ...clone(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
        quickMeta: { bvTotal },
      };
      expect(registry.upcast('game_created', 1, payload).payload).toEqual(
        payload,
      );
    },
  );

  it.each([
    null,
    [],
    {},
    { bvTotal: '3909' },
    { bvTotal: -1 },
    { bvTotal: NaN },
    { bvTotal: Infinity },
    { bvTotal: -Infinity },
    { bvTotal: 3909, extra: true },
  ])('rejects unsupported Quick Game metadata %j', (quickMeta) => {
    const payload = {
      ...clone(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
      quickMeta,
    };
    expect(() => registry.upcast('game_created', 1, payload)).toThrow(
      UnsupportedReplayHistoryError,
    );
  });

  it('invalidates the prior GameCreated parser fingerprint without affecting other histories', () => {
    const previous = new ReplaySchemaRegistry({
      events: COMBAT_LIFECYCLE_BASELINE_SCHEMA_PACK.map((event) => ({
        ...event,
        schemas: event.schemas.map((schema) => ({
          ...schema,
          schemaId:
            event.eventType === 'game_created'
              ? 'combat.game_created.v1.custom-construction-1'
              : schema.schemaId,
        })),
      })),
    });
    const created = [{ eventType: 'game_created', schemaVersion: 1 }];
    expect(registry.fingerprintPipeline(created)).not.toBe(
      previous.fingerprintPipeline(created),
    );
    const untouched = [{ eventType: 'turn_started', schemaVersion: 1 }];
    expect(registry.fingerprintPipeline(untouched)).toBe(
      previous.fingerprintPipeline(untouched),
    );
  });
});
