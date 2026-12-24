/**
 * Native aerospace `DamageApplied` replay contract.
 *
 * Drives the live producer (`resolveAttack` -> `emitAerospaceAttackHit`)
 * and proves its `aerospaceState` / `aerospaceEvents` payload passes every
 * stored-event gate (single-player writer, match broadcast, Replay Library
 * NDJSON) and rebuilds the same state. Hostile nested payloads fail closed,
 * historical BattleMech payloads still parse, and the revised schemaId
 * invalidates checkpoints cut under the previous parser.
 */

import type { z } from 'zod';

import type { IGameEvent } from '@/types/gameplay';
import type { AerospaceArc } from '@/types/unit/AerospaceArcTypes';
import type {
  IComponentDestroyedEvent,
  IControlRollEvent,
  ISIReducedEvent,
  IUnitDestroyedEvent,
} from '@/utils/gameplay/aerospace/events';
import type {
  IAerospaceCombatState,
  IFlightState,
} from '@/utils/gameplay/aerospace/state';

import { Facing, GameEventType, GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createAttackDeclaredEvent } from '@/utils/gameplay/gameEvents';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSession';
import { resolveAttack } from '@/utils/gameplay/gameSessionAttackResolution';

import type {
  aerospaceCombatStateSchema,
  aerospaceDamageEventSchema,
} from '../CombatAerospaceDamageSchemas';

import { VALID_COMBAT_DAMAGE_EVENT_PAYLOADS } from '../__fixtures__/CombatDamageBaselineSchemaPack.fixture';
import { flightStateSchema } from '../CombatAerospaceDamageSchemas';
import { REPLAY_BASELINE_DOMAIN_SCHEMA_PACK } from '../ReplayBaselineDomainRegistry';
import {
  createReplayCheckpointMetadata,
  evaluateReplayCheckpointCompatibility,
  selectReplayRecoveryBase,
} from '../ReplayCheckpointCompatibility';
import { REPLAY_SURFACE_REGISTRY } from '../ReplayEventAcceptance';
import { loadReplayLibraryNdjson } from '../ReplayLibraryLoadPipeline';
import {
  ReplaySchemaRegistry,
  UnsupportedReplayHistoryError,
} from '../ReplaySchemaRegistry';

type Payload = Record<string, unknown>;

// Schema/producer drift is a compile error. The stored state mirrors
// IAerospaceCombatState, and each accepted event arm mirrors its resolver
// interface on the wire (enum tags as their string values; UnitDestroyed
// narrowed to the damage causes, crit arcs to hit arcs). `readonly` is a
// compile-time view only.
type Assignable<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;
// Mutual assignability ignores an extra optional key, so keys match too.
type Equals<A, B> =
  Assignable<A, B> extends true ? Assignable<keyof A, keyof B> : false;
type Plain<T> = T extends string | number | boolean | undefined
  ? T
  : { -readonly [K in keyof T]: Plain<T[K]> };
type Wire<T extends { readonly type: string }> = Plain<Omit<T, 'type'>> & {
  type: `${T['type']}`;
};
type StoredState = z.infer<typeof aerospaceCombatStateSchema>;
type StoredEvent = z.infer<typeof aerospaceDamageEventSchema>;
type Arm<T extends StoredEvent['type']> = Extract<StoredEvent, { type: T }>;
const ALIGNMENT: readonly true[] = [
  true satisfies Equals<StoredState, Plain<IAerospaceCombatState>>,
  true satisfies Equals<
    StoredState['armorByArc'],
    Plain<IAerospaceCombatState['armorByArc']>
  >,
  true satisfies Equals<Arm<'SIReduced'>, Wire<ISIReducedEvent>>,
  true satisfies Equals<Arm<'ControlRoll'>, Wire<IControlRollEvent>>,
  true satisfies Equals<
    Arm<'ComponentDestroyed'>,
    Wire<IComponentDestroyedEvent> & {
      arc?: Exclude<AerospaceArc, AerospaceArc.FUSELAGE>;
    }
  >,
  true satisfies Equals<
    Arm<'UnitDestroyed'>,
    Wire<IUnitDestroyedEvent> & {
      cause:
        | 'si_zero'
        | 'catastrophic_crit'
        | 'engine_destroyed'
        | 'fuel_explosion';
    }
  >,
];

const d6Sequence = (values: readonly number[]) => {
  let index = 0;
  return () => values[index++] ?? 4;
};

/**
 * Atlas PPC (25) into the Stuka's nose: hit roll [3,4] = Nose, and the 20 past
 * the armor take 10 off the structure. A Stuka with 2 is gone at once
 * (SIReduced, UnitDestroyed). One with more lives, and crit [4,4] strikes the
 * control surfaces, which a front location roll of 7 puts at risk.
 */
function resolveLiveAerospaceHit(maxSI: number): {
  readonly gameId: string;
  readonly events: readonly IGameEvent[];
} {
  const session = createGameSession(
    {
      mapRadius: 3,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'atlas',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-p1',
        gunnery: 3,
        piloting: 4,
      },
      {
        id: 'stuka',
        name: 'Stuka',
        side: GameSide.Opponent,
        unitRef: 'aerospace:stuka-stu-k5',
        pilotRef: 'pilot-o1',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.AEROSPACE,
        aerospaceInit: {
          maxSI,
          armorByArc: { nose: 5, leftWing: 10, rightWing: 10, aft: 5 },
          heatSinks: 10,
          fuelPoints: 40,
          safeThrust: 4,
          maxThrust: 6,
          altitude: 2,
          airborneState: 'airborne',
        },
      },
    ],
    { id: 'native-aero-damage-replay' },
  );
  const declared = createAttackDeclaredEvent(
    session.id,
    session.events.length,
    1,
    'atlas',
    'stuka',
    ['ppc-1'],
    4,
    [],
    [
      {
        weaponId: 'ppc-1',
        weaponName: 'PPC',
        damage: 25,
        heat: 10,
        toHitNumber: 4,
      },
    ],
  );
  const resolved = resolveAttack(
    session,
    declared,
    () => ({ dice: [5, 5], total: 10, isSnakeEyes: false, isBoxcars: false }),
    d6Sequence([3, 4, 4, 4, 1]),
  );
  return { gameId: session.id, events: resolved.events };
}

const live = resolveLiveAerospaceHit(2);
const liveDamage = live.events.find(
  (event) => event.type === GameEventType.DamageApplied,
);
if (!liveDamage) throw new Error('Live aerospace hit emitted no DamageApplied');
const produced = JSON.parse(JSON.stringify(liveDamage.payload)) as Payload;
/**
 * As an older battle stored it, with the control roll it made at the hit and
 * the critical it still rolled for a destroyed aircraft.
 */
const livePayload = JSON.parse(JSON.stringify(produced)) as Payload;
(livePayload['aerospaceEvents'] as Payload[]).splice(1, 0, {
  type: 'ControlRoll',
  unitId: 'stuka',
  targetNumber: 6,
  rollTotal: 2,
  dice: [1, 1],
  passed: false,
  modifier: 1,
});
(livePayload['aerospaceEvents'] as Payload[]).splice(2, 0, {
  type: 'ComponentDestroyed',
  unitId: 'stuka',
  component: 'controlSurfaces',
  arc: 'Nose',
  noLastingDamage: true,
});

const rejectionCode = (payload: unknown): string | null => {
  try {
    REPLAY_SURFACE_REGISTRY.upcast(GameEventType.DamageApplied, 1, payload);
    return null;
  } catch (error) {
    if (error instanceof UnsupportedReplayHistoryError) return error.code;
    throw error;
  }
};

describe('native aerospace DamageApplied replay', () => {
  it('emits the full resolved aerospace payload from the live producer', () => {
    const events = produced['aerospaceEvents'] as readonly Payload[];
    expect(events.map((event) => event['type'])).toEqual([
      'SIReduced',
      'UnitDestroyed',
    ]);
    expect(events[0]).toMatchObject({ damageApplied: 10, halvedFrom: 20 });
    expect((produced['aerospaceState'] as Payload)['thrustPenalty']).toBe(0);
    expect(produced['locationDestroyed']).toBe(true);
  });

  it('accepts the live payload at v1 byte-for-byte', () => {
    expect(
      REPLAY_SURFACE_REGISTRY.upcast(
        GameEventType.DamageApplied,
        1,
        livePayload,
      ).payload,
    ).toEqual(livePayload);
  });

  it.each([
    'simulation-report-jsonl',
    'match-log-idb',
    'match-broadcast',
  ] as const)(
    'passes the %s writer gate without an unreadable stamp',
    (formatId) => {
      for (const event of live.events) {
        const prepared = prepareEventForSerialization(event, formatId);
        expect(prepared.replayIntegrity).toBeUndefined();
      }
    },
  );

  it('keeps the producer type alignment checks live', () => {
    expect(ALIGNMENT.every(Boolean)).toBe(true);
  });

  it('accepts a live hit the unit survives', () => {
    const survived = resolveLiveAerospaceHit(11).events;
    const bytes = survived.map((event) => JSON.stringify(event)).join('\n');
    const loaded = loadReplayLibraryNdjson(bytes, 'native-aero/survived');
    expect(loaded.kind).toBe('loaded');
    const damage = survived.find(
      (event) => event.type === GameEventType.DamageApplied,
    )?.payload as Payload;
    expect(damage['locationDestroyed']).toBe(false);
    expect((damage['aerospaceState'] as Payload)['currentSI']).toBe(1);
    expect(damage['aerospaceEvents']).toEqual([
      expect.objectContaining({ type: 'SIReduced', damageApplied: 10 }),
      expect.objectContaining({
        component: 'controlSurfaces',
        noLastingDamage: true,
      }),
    ]);
  });

  it('accepts a catastrophic crit destruction cause', () => {
    const payload = JSON.parse(JSON.stringify(livePayload)) as Payload;
    (payload['aerospaceEvents'] as Payload[])[3]['cause'] = 'catastrophic_crit';
    expect(rejectionCode(payload)).toBeNull();
  });

  it('loads through the Replay Library and rebuilds identical state', () => {
    const bytes = live.events.map((event) => JSON.stringify(event)).join('\n');
    const loaded = loadReplayLibraryNdjson(bytes, 'native-aero/replay');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    const direct = hydrateGameSessionFromEvents(
      live.gameId,
      JSON.parse(JSON.stringify(live.events)) as IGameEvent[],
    );
    const rebuilt = hydrateGameSessionFromEvents(live.gameId, loaded.events);
    expect(rebuilt.currentState).toStrictEqual(direct.currentState);
    const stuka = rebuilt.currentState.units['stuka'];
    expect(stuka.combatState?.kind).toBe('aero');
  });

  const state = (p: Payload) => p['aerospaceState'] as Payload;
  const events = (p: Payload) => p['aerospaceEvents'] as Payload[];
  const HOSTILE: readonly [string, (p: Payload) => void][] = [
    ['extra state key', (p) => (state(p)['ammo'] = 3)],
    [
      'extra armor key',
      (p) => {
        (state(p)['armorByArc'] as Payload)['fuselage'] = 1;
        (state(p)['armorByArcMax'] as Payload)['fuselage'] = 1;
      },
    ],
    ['extra event key', (p) => (events(p)[0]['note'] = 'x')],
    ['missing state field', (p) => delete state(p)['heatSinks']],
    ['negative SI', (p) => (state(p)['currentSI'] = -1)],
    [
      'SI above max',
      (p) => ((state(p)['currentSI'] = 3), (p['structureRemaining'] = 3)),
    ],
    [
      'armor above max',
      (p) => ((state(p)['armorByArc'] as Payload)['aft'] = 6),
    ],
    [
      'armor arc not in max',
      (p) => ((state(p)['armorByArc'] as Payload)['leftSide'] = 0),
    ],
    ['string heat', (p) => (state(p)['heat'] = '5')],
    ['fractional rolls failed', (p) => (state(p)['controlRollsFailed'] = 0.5)],
    ['off-map turn below sentinel', (p) => (state(p)['offMapReturnTurn'] = -2)],
    ['unknown airborne state', (p) => (state(p)['airborneState'] = 'orbit')],
    ['null dogfight', (p) => (state(p)['dogfightWith'] = null)],
    ['SI disagrees with structure', (p) => (p['structureRemaining'] = 2)],
    [
      'destroyed flag without state',
      (p) => ((state(p)['destroyed'] = false), events(p).pop()),
    ],
    [
      'fuselage location',
      (p) => ((p['location'] = 'Fuselage'), delete events(p)[2]['arc']),
    ],
    [
      'ground location',
      (p) => ((p['location'] = 'center_torso'), delete events(p)[2]['arc']),
    ],
    ['events without state', (p) => delete p['aerospaceState']],
    ['foreign event unit', (p) => (events(p)[1]['unitId'] = 'atlas')],
    ['crit arc differs from hit', (p) => (events(p)[2]['arc'] = 'Aft')],
    ['die out of range', (p) => (events(p)[1]['dice'] = [0, 7])],
    ['three dice', (p) => (events(p)[1]['dice'] = [1, 1, 1])],
    ['SI rising', (p) => (events(p)[0]['newSI'] = 9)],
    ['unknown component', (p) => (events(p)[2]['component'] = 'bombBay')],
    [
      'non-damage event type',
      (p) => (events(p)[0] = { type: 'FuelDepleted', unitId: 'stuka' }),
    ],
    [
      'UnitDestroyed on intact unit',
      (p) => (
        (state(p)['destroyed'] = false), (p['locationDestroyed'] = false)
      ),
    ],
    [
      'off-board destruction cause',
      (p) => (events(p)[3]['cause'] = 'fuel_off_board'),
    ],
    [
      'unbounded events',
      (p) =>
        (p['aerospaceEvents'] = Array.from({ length: 9 }, () => events(p)[0])),
    ],
    [
      'events not an array',
      (p) => (p['aerospaceEvents'] = { 0: events(p)[0] }),
    ],
  ];

  it('loads an old recording and folds what it recorded', () => {
    // Recorded before MegaMek's table: a component that table does not have,
    // no sensor or FCS counters and no mark on the control hit.
    const payload = JSON.parse(JSON.stringify(livePayload)) as Payload;
    events(payload)[2] = {
      type: 'ComponentDestroyed',
      unitId: 'stuka',
      component: 'catastrophic',
      arc: 'Nose',
    };
    events(payload)[3]['cause'] = 'catastrophic_crit';
    state(payload)['crewStunned'] = true;
    state(payload)['thrustPenalty'] = 1;
    const bytes = live.events
      .map((event) =>
        JSON.stringify(
          event.type === GameEventType.DamageApplied
            ? { ...event, payload }
            : event,
        ),
      )
      .join('\n');

    const loaded = loadReplayLibraryNdjson(bytes, 'native-aero/old');

    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    const stuka = hydrateGameSessionFromEvents(live.gameId, loaded.events)
      .currentState.units['stuka'];
    expect(stuka.destroyed).toBe(true);
    expect(stuka.combatState).toEqual({
      kind: 'aero',
      state: state(payload),
    });
  });

  it.each(HOSTILE)('rejects %s', (_name, mutate) => {
    const payload = JSON.parse(JSON.stringify(livePayload)) as Payload;
    mutate(payload);
    expect(rejectionCode(payload)).toBe('invalid-payload');
  });

  it('keeps historical BattleMech and redacted-source payloads valid', () => {
    const mech = VALID_COMBAT_DAMAGE_EVENT_PAYLOADS['damage_applied'];
    expect(
      REPLAY_SURFACE_REGISTRY.upcast(GameEventType.DamageApplied, 1, mech)
        .payload,
    ).toEqual(mech);
    const legacy = {
      unitId: 'u',
      location: 'center_torso',
      damage: 5,
      armorRemaining: 0,
      structureRemaining: 10,
      locationDestroyed: false,
    };
    expect(rejectionCode(legacy)).toBeNull();
    expect(
      rejectionCode({ ...legacy, sourceUnitId: 'a', attackId: 'x' }),
    ).toBeNull();
  });

  it('invalidates checkpoints cut under the pre-aerospace DamageApplied parser', () => {
    const damageId = REPLAY_SURFACE_REGISTRY.fingerprintPipeline([
      { eventType: GameEventType.DamageApplied, schemaVersion: 1 },
    ]);
    const oldRegistry = new ReplaySchemaRegistry({
      events: REPLAY_BASELINE_DOMAIN_SCHEMA_PACK.map((entry) => ({
        ...entry,
        schemas: entry.schemas.map((schema) => ({
          ...schema,
          schemaId:
            entry.eventType === GameEventType.DamageApplied
              ? 'combat.damage_applied.v1'
              : schema.schemaId,
        })),
      })),
    });
    const versions = [
      { eventType: GameEventType.DamageApplied, schemaVersion: 1 },
    ];
    const common = {
      streamId: live.gameId,
      branchId: 'root',
      projectorId: 'combat.reducer',
      projectorVersion: 1,
    };
    const checkpoint = createReplayCheckpointMetadata({
      ...common,
      revision: 1,
      schemaPipelineFingerprint: oldRegistry.fingerprintPipeline(versions),
      sourceTailDigest: 'a'.repeat(64),
      stateDigest: 'b'.repeat(64),
    });
    const expectation = { ...common, schemaPipelineFingerprint: damageId };
    expect(
      evaluateReplayCheckpointCompatibility(checkpoint, expectation),
    ).toEqual({
      compatible: false,
      mismatches: ['schemaPipelineFingerprint'],
    });
    expect(selectReplayRecoveryBase([checkpoint], expectation)).toEqual({
      kind: 'full-replay',
    });
  });
});

it('stores the state of an aircraft after any flight', () => {
  const flight: Required<IFlightState> = {
    path: [
      { q: 0, r: 1 },
      { q: 0, r: 0 },
    ],
    facings: [Facing.North, Facing.North],
    straightHexes: 1,
    thrust: 1,
    thrustInOneHex: 1,
    overThrust: true,
    descent: 1,
    exit: 'return',
    struck: 'foe',
    pulledUp: true,
    strafing: { terrain: 1 },
    bombed: 'dive-bomb',
  };
  expect(flightStateSchema.parse(flight)).toEqual(flight);
});
