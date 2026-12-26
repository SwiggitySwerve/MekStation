/**
 * Combat ranged/indirect baseline schema pack contract (replay-safety
 * PR 6).
 *
 * Pins: the pack is frozen and every variant refuses a
 * missing/extra/ill-typed mutation matrix; `attack_resolved` accepts BOTH
 * its public and fog-of-war REDACTED stored forms and the redacted form has
 * its own mutation coverage.
 *
 * Valid fixtures are checked for every pack in
 * ReplayBaselineDomainRegistry.test.ts, unknown types and versions in
 * ReplaySchemaRegistry.test.ts; the runtime import boundary in
 * ReplayDependencyBoundary.test.ts.
 */

import {
  REDACTED_ATTACK_RESOLVED_PAYLOAD,
  VALID_COMBAT_RANGED_EVENT_PAYLOADS,
} from '../__fixtures__/CombatRangedBaselineSchemaPack.fixture';
import {
  COMBAT_RANGED_BASELINE_SCHEMA_PACK,
  COMBAT_RANGED_EVENT_TYPES,
} from '../CombatRangedBaselineSchemaPack';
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
  attack_declared: [
    (p) => delete p['toHitNumber'],
    (p) => (p['calledShot'] = 'head'),
    (p) => {
      const modifiers = p['modifiers'] as MutablePayload[];
      modifiers[0]['value'] = 'four';
    },
  ],
  attack_invalid: [
    (p) => delete p['reason'],
    (p) => (p['retryable'] = true),
    (p) => (p['reason'] = 'GunneryTooLow'),
  ],
  attack_locked: [
    (p) => delete p['unitId'],
    (p) => (p['lockedBy'] = 'host'),
    (p) => (p['unitId'] = 7),
  ],
  attacks_revealed: [
    (p) => delete p['attackCount'],
    (p) => (p['revealedBy'] = 'host'),
    (p) => (p['unitIds'] = 'all'),
  ],
  attack_resolved: [
    // Neither the public nor the redacted form allows a missing targetId.
    (p) => delete p['targetId'],
    // An extra field breaks BOTH strict union arms.
    (p) => (p['critical'] = true),
    (p) => (p['roll'] = 'nine'),
  ],
  spotting_declared: [
    (p) => delete p['targetId'],
    (p) => (p['losQuality'] = 'clear'),
    (p) => (p['turn'] = 'two'),
  ],
  indirect_fire_spotter_selected: [
    // `spotterId` may be absent: the fog filter removes a hidden spotter.
    (p) => delete p['weaponId'],
    (p) => (p['spotterGunnery'] = 4),
    (p) => (p['basis'] = 'narc'),
  ],
  indirect_fire_spotter_lost: [
    (p) => delete p['reason'],
    (p) => (p['unexpected'] = true),
    (p) => (p['toHitPenalty'] = 'one'),
  ],
  indirect_fire_forward_observer: [
    (p) => delete p['penaltyCancelled'],
    (p) => (p['spotterSkillModifier'] = 0),
    (p) => (p['penaltyCancelled'] = 'one'),
  ],
  indirect_fire_narc_override: [
    (p) => delete p['basis'],
    (p) => (p['beaconTurn'] = 1),
    (p) => (p['spotterId'] = 'player-2-locust-lct-1v'),
  ],
  ammo_consumed: [
    (p) => delete p['roundsRemaining'],
    (p) => (p['jammed'] = false),
    (p) => (p['roundsConsumed'] = 'one'),
  ],
  ams_interception: [
    (p) => delete p['resolution'],
    (p) => (p['unexpected'] = true),
    (p) => (p['resolution'] = 'laser-grid'),
  ],
  designator_marker_applied: [
    (p) => delete p['marker'],
    (p) => (p['duration'] = 3),
    (p) => (p['podType'] = 'thunder'),
  ],
  weapon_jam_changed: [
    (p) => delete p['jammed'],
    (p) => (p['turn'] = 3),
    (p) => (p['roll'] = 'eight'),
  ],
  hex_attack_declared: [
    (p) => delete p['hex'],
    (p) => (p['targetId'] = 'locust-lct-1v'),
    (p) => (p['targetKind'] = 'water'),
  ],
  hex_attack_resolved: [
    (p) => delete p['roll'],
    (p) => (p['targetId'] = 'locust-lct-1v'),
    (p) => (p['damage'] = 'five'),
  ],
  artillery_fired: [
    (p) => delete p['landsTurn'],
    (p) => (p['hex'] = { q: 2, r: -1 }),
    (p) => (p['heat'] = 'ten'),
  ],
};

describe('combat ranged/indirect baseline schema pack', () => {
  const registry = new ReplaySchemaRegistry({
    events: COMBAT_RANGED_BASELINE_SCHEMA_PACK,
  });

  it('registers a frozen pack', () => {
    expect(Object.isFrozen(COMBAT_RANGED_BASELINE_SCHEMA_PACK)).toBe(true);
  });

  it('accepts the fog-of-war REDACTED attack_resolved stored form', () => {
    const result = registry.upcast(
      'attack_resolved',
      1,
      REDACTED_ATTACK_RESOLVED_PAYLOAD,
    );
    expect(result.payload).toEqual(REDACTED_ATTACK_RESOLVED_PAYLOAD);
  });

  it('accepts what a fogged viewer now receives from a hidden attacker', () => {
    const { toHitNumber: _withheld, ...shot } =
      REDACTED_ATTACK_RESOLVED_PAYLOAD;
    const interception = {
      defenderId: 'player-1',
      targetId: 'player-1',
      amsWeaponId: 'ams-1',
      projectilesIntercepted: 4,
      ammoConsumed: 1,
      roll: [3, 5],
    };
    expect(registry.upcast('attack_resolved', 1, shot).payload).toEqual(shot);
    expect(
      registry.upcast('ams_interception', 1, interception).payload,
    ).toEqual(interception);
  });

  it('rejects redacted-form mutations (missing/extra/ill-typed)', () => {
    const redactedMutations: readonly ((p: MutablePayload) => void)[] = [
      (p) => delete p['roll'],
      (p) => (p['weaponId'] = 'weapon-ac20-1'),
      (p) => (p['hit'] = 'yes'),
    ];
    for (const mutate of redactedMutations) {
      const payload = clone(REDACTED_ATTACK_RESOLVED_PAYLOAD);
      mutate(payload);
      let code: string | null = null;
      try {
        registry.upcast('attack_resolved', 1, payload);
      } catch (error) {
        if (error instanceof UnsupportedReplayHistoryError) code = error.code;
        else throw error;
      }
      expect(code).toBe('invalid-payload');
    }
  });

  it.each(COMBAT_RANGED_EVENT_TYPES)(
    '%s rejects its missing/extra/ill-typed mutation matrix',
    (eventType) => {
      const mutations = MUTATIONS[eventType];
      expect(mutations).toHaveLength(3);
      for (const mutate of mutations) {
        const payload = clone(VALID_COMBAT_RANGED_EVENT_PAYLOADS[eventType]);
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

  it('accepts the stored projection-enriched weaponAttacks form', () => {
    const payload = {
      attackerId: 'atlas-as7-d',
      targetId: 'locust-lct-1v',
      weapons: ['weapon-1'],
      toHitNumber: 8,
      modifiers: [],
      weaponAttacks: [
        {
          weaponId: 'weapon-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
          mode: 'Direct',
          rangeBracket: 'medium',
          toHitNumber: null,
          modifiers: [],
        },
      ],
    };
    const upcast = registry.upcast('attack_declared', 1, payload);
    expect(upcast.payload).toEqual(payload);
  });

  it('accepts the attack values of an aircraft and what a missile defence took off them', () => {
    const declared = {
      attackerId: 'stuka',
      targetId: 'atlas-as7-d',
      weapons: ['lrm-20'],
      toHitNumber: 8,
      modifiers: [],
      weaponAttacks: [
        {
          weaponId: 'lrm-20',
          weaponName: 'LRM 20',
          damage: 20,
          attackValues: [12, 12, 12, 0],
          heat: 6,
          toHitNumber: 8,
          modifiers: [],
        },
      ],
    };
    const interception = {
      ...clone(VALID_COMBAT_RANGED_EVENT_PAYLOADS['ams_interception']),
      resolution: 'attack-value',
    };
    expect(registry.upcast('attack_declared', 1, declared).payload).toEqual(
      declared,
    );
    expect(
      registry.upcast('ams_interception', 1, interception).payload,
    ).toEqual(interception);
  });
});
