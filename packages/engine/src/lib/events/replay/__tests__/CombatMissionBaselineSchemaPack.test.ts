/**
 * Combat terrain/mission/morale/withdrawal baseline schema pack contract
 * (replay-safety PR 9B).
 *
 * Pins: the pack is frozen and every variant refuses a
 * missing/extra/ill-typed mutation matrix, the command-result mutations
 * reach the projected envelope, and the JSON-value grammar's bound is
 * proven (a function inside `publicEffect` is rejected).
 *
 * Valid fixtures are checked for every pack in
 * ReplayBaselineDomainRegistry.test.ts, unknown types and versions in
 * ReplaySchemaRegistry.test.ts; the runtime import boundary in
 * ReplayDependencyBoundary.test.ts.
 */

import { VALID_COMBAT_MISSION_EVENT_PAYLOADS } from '../__fixtures__/CombatMissionBaselineSchemaPack.fixture';
import {
  COMBAT_MISSION_BASELINE_SCHEMA_PACK,
  COMBAT_MISSION_EVENT_TYPES,
} from '../CombatMissionBaselineSchemaPack';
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
  command_result_published: [
    (p) => delete (p['result'] as MutablePayload)['diagnosticEvent'],
    (p) => ((p['result'] as MutablePayload)['privateEffect'] = { gm: true }),
    (p) => ((p['result'] as MutablePayload)['status'] = 'maybe'),
  ],
  terrain_changed: [
    (p) => delete p['terrain'],
    (p) => (p['burning'] = true),
    (p) => (p['reason'] = 'earthquake'),
  ],
  minefield_changed: [
    (p) => delete p['operation'],
    (p) => (p['sweepRadius'] = 2),
    (p) => (p['operation'] = 'disarm'),
  ],
  emp_minefield_effect_applied: [
    (p) => delete p['modifiedRoll'],
    (p) => (p['unexpected'] = true),
    (p) => (p['effect'] = 'meltdown'),
  ],
  unit_shocked: [
    (p) => delete p['roll'],
    (p) => (p['unexpected'] = true),
    (p) => (p['effect'] = 'meltdown'),
  ],
  retreat_triggered: [
    (p) => delete p['edge'],
    (p) => (p['panicked'] = true),
    (p) => (p['reason'] = 'low_ammo'),
  ],
  unit_retreated: [
    (p) => delete p['retreatEdge'],
    (p) => (p['salvageLeft'] = false),
    (p) => (p['turn'] = 'six'),
  ],
  unit_ejected: [
    (p) => delete p['reason'],
    (p) => (p['chuteFailed'] = false),
    (p) => (p['reason'] = 'panic'),
  ],
  objective_captured: [
    (p) => delete p['capturingSide'],
    (p) => (p['points'] = 5),
    (p) => (p['capturingSide'] = 'mercenary'),
  ],
  objective_lost: [
    (p) => delete p['losingSide'],
    (p) => (p['contested'] = true),
    (p) => (p['turn'] = 'five'),
  ],
  objective_progress: [
    (p) => delete p['holdProgress'],
    (p) => (p['unexpected'] = true),
    (p) => (p['holdTurnsRequired'] = 'two'),
  ],
  victory_points_scored: [
    (p) => delete p['points'],
    (p) => (p['total'] = 3),
    (p) => (p['side'] = 'neutral'),
  ],
  arrival_hex_chosen: [
    (p) => delete p['hex'],
    (p) => (p['turn'] = 4),
    (p) => (p['taken'] = false),
  ],
  unit_arrived: [
    (p) => delete p['position'],
    (p) => (p['edge'] = 'north'),
    (p) => (p['facing'] = 'south'),
  ],
  unit_boarded: [
    (p) => delete p['carrierId'],
    (p) => (p['position'] = { q: 0, r: 0 }),
    (p) => (p['room'] = -1),
  ],
  unit_got_off: [
    (p) => delete p['position'],
    (p) => (p['room'] = 0),
    (p) => (p['facing'] = 'south'),
  ],
  victory_proposal_changed: [
    (p) => delete p['winner'],
    (p) => (p['turn'] = 4),
    (p) => (p['winner'] = 'nobody'),
  ],
  morale_shifted: [
    (p) => delete p['cause'],
    (p) => (p['magnitude'] = 1),
    (p) => (p['to'] = 'PANICKED'),
  ],
  withdrawal_declared: [
    (p) => delete p['declaredBy'],
    (p) => (p['unexpected'] = true),
    (p) => (p['declaredBy'] = 'gm'),
  ],
  forced_withdrawal_triggered: [
    (p) => delete p['reason'],
    (p) => (p['overridden'] = false),
    (p) => (p['reason'] = 'out_of_ammo'),
  ],
};

describe('combat terrain/mission/morale/withdrawal baseline schema pack', () => {
  const registry = new ReplaySchemaRegistry({
    events: COMBAT_MISSION_BASELINE_SCHEMA_PACK,
  });

  it('registers a frozen pack', () => {
    expect(Object.isFrozen(COMBAT_MISSION_BASELINE_SCHEMA_PACK)).toBe(true);
  });

  it.each(COMBAT_MISSION_EVENT_TYPES)(
    '%s rejects its missing/extra/ill-typed mutation matrix',
    (eventType) => {
      const mutations = MUTATIONS[eventType];
      expect(mutations).toHaveLength(3);
      for (const mutate of mutations) {
        const payload = clone(VALID_COMBAT_MISSION_EVENT_PAYLOADS[eventType]);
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

  it('bounds publicEffect to the closed JSON grammar (no non-JSON values)', () => {
    const payload = clone(
      VALID_COMBAT_MISSION_EVENT_PAYLOADS['command_result_published'],
    );
    ((payload['result'] as MutablePayload)['publicEffect'] as MutablePayload)[
      'callback'
    ] = () => 42;
    let code: string | null = null;
    try {
      registry.upcast('command_result_published', 1, payload);
    } catch (error) {
      if (error instanceof UnsupportedReplayHistoryError) code = error.code;
      else throw error;
    }
    expect(code).toBe('invalid-payload');
  });
});
