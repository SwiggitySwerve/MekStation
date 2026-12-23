/**
 * Fog-of-war credit and native-state redaction for `DamageApplied` and
 * `UnitDestroyed`.
 *
 * - A hidden target never reveals rich native state (`aerospaceState`,
 *   `aerospaceEvents`, or any future family payload) to a viewer who only
 *   sees the shooter.
 * - An owned or visible target never reveals a hidden source or killer id
 *   (`sourceUnitId`, `attackId`, `killerUnitId`, or an `actorId` naming it).
 * - Legacy BattleMech payloads, fog-off delivery and spectators keep their
 *   prior result.
 *
 * @spec openspec/specs/fog-of-war/spec.md (Event Redaction Rules)
 * @spec openspec/specs/fog-of-war/spec.md (Combat-State Redaction for Hidden Units)
 */

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { COMBAT_DAMAGE_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatDamageBaselineSchemaPack';
import {
  filterEventForPlayer,
  filterEventForSpectator,
  FogOfWarVisibilityCache,
} from '@/lib/multiplayer/server/fogOfWar';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type GameEventPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameState,
  type IUnitDestroyedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { AerospaceEventType } from '@/utils/gameplay/aerospace/events';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { createCriticalHitEvent } from '@/utils/gameplay/gameEvents/statusCritical';

const PLAYER_A = 'pid_a';
const PLAYER_B = 'pid_b';
/** Owns no side: an observer whose knowledge comes only from LOS. */
const OBSERVER = 'pid_c';

type SeeFn = (playerId: string, unitId: string, state: IGameState) => boolean;

function makeUnit(id: string, side: GameSide): IUnitGameState {
  return {
    id,
    side,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}

/** `shooter` is Player (pid_a); `target` and `cover` are Opponent (pid_b). */
function makeState(): IGameState {
  return {
    gameId: 'game-credit',
    status: GameStatus.Active,
    turn: 3,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: {
      shooter: makeUnit('shooter', GameSide.Player),
      target: makeUnit('target', GameSide.Opponent),
      cover: makeUnit('cover', GameSide.Opponent),
    },
    turnEvents: [],
    sideOwners: {
      [GameSide.Player]: PLAYER_A,
      [GameSide.Opponent]: PLAYER_B,
    },
  } as IGameState;
}

function makeEvent(
  type: GameEventType,
  payload: GameEventPayload,
  actorId?: string,
): IGameEvent {
  return deepFreeze({
    id: `evt-${type}`,
    gameId: 'game-credit',
    sequence: 20,
    timestamp: '2026-12-13T00:00:00.000Z',
    type,
    turn: 3,
    phase: GamePhase.WeaponAttack,
    ...(actorId !== undefined ? { actorId } : {}),
    payload,
  });
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const MECH_DAMAGE: IDamageAppliedPayload = {
  unitId: 'target',
  location: 'center_torso',
  damage: 5,
  armorRemaining: 12,
  structureRemaining: 16,
  locationDestroyed: false,
};

function aeroState() {
  return {
    ...createAerospaceCombatState({
      maxSI: 8,
      armorByArc: { nose: 20, leftWing: 14, rightWing: 14, aft: 10 },
      heatSinks: 10,
      fuelPoints: 400,
      safeThrust: 5,
      maxThrust: 8,
      altitude: 6,
      currentVelocity: 4,
    }),
    currentSI: 6,
    heat: 5,
  };
}

function aeroDamage(
  extra: Partial<IDamageAppliedPayload> = {},
): IDamageAppliedPayload {
  return {
    unitId: 'target',
    location: 'nose',
    damage: 7,
    armorRemaining: 13,
    structureRemaining: 6,
    locationDestroyed: false,
    criticals: ['avionics'],
    aerospaceState: aeroState(),
    aerospaceEvents: [
      {
        type: AerospaceEventType.SI_REDUCED,
        unitId: 'target',
        previousSI: 8,
        newSI: 6,
        damage: 2,
      } as never,
    ],
    ...extra,
  };
}

function damageEvent(payload: IDamageAppliedPayload, actorId = payload.unitId) {
  return makeEvent(GameEventType.DamageApplied, payload, actorId);
}

function destroyedEvent(payload: IUnitDestroyedPayload, actorId?: string) {
  return makeEvent(GameEventType.UnitDestroyed, payload, actorId);
}

const sees =
  (...visible: string[]): SeeFn =>
  (_playerId, unitId) =>
    visible.includes(unitId);

function filter(event: IGameEvent, playerId: string, canSeeUnit: SeeFn) {
  return filterEventForPlayer(event, playerId, makeState(), {
    fogOfWar: true,
    cache: new FogOfWarVisibilityCache(),
    canSeeUnit,
  });
}

const RICH_KEYS = ['aerospaceState', 'aerospaceEvents'] as const;
const CREDIT_KEYS = ['sourceUnitId', 'attackId', 'killerUnitId'] as const;

function payloadKeys(event: IGameEvent | null): string[] {
  expect(event).not.toBeNull();
  return Object.keys(event?.payload ?? {});
}

function parseCombatPayload(type: GameEventType, payload: unknown): unknown {
  const registration = COMBAT_DAMAGE_BASELINE_SCHEMA_PACK.find(
    (entry) => entry.eventType === type,
  );
  if (!registration) throw new Error(`no schema for ${type}`);
  return registration.schemas[0].parse(payload);
}

describe('AttackResolved: a viewer who only knows the target', () => {
  const publicShot = {
    targetId: 'target',
    roll: 8,
    hit: true,
    location: 'Nose',
    damage: 7,
    rolls: [3, 5],
  };
  const event = deepFreeze({
    ...makeEvent(
      GameEventType.AttackResolved,
      {
        ...publicShot,
        toHitNumber: 6,
        attackerId: 'shooter',
        weaponId: 'private-mount',
        ammoBinId: 'private-bin',
        attackerArc: 'front',
        heat: 2,
      },
      'shooter',
    ),
    side: GameSide.Player,
  });

  it.each([PLAYER_B, OBSERVER])(
    'redacts every shooter field for %s',
    (viewer) => {
      const delivered = filter(event, viewer, sees('target'));
      if (!delivered) throw new Error('Known target lost its attack result');
      expect(delivered.payload).toEqual(publicShot);
      expect(delivered.actorId).toBeUndefined();
      expect(delivered.side).toBeUndefined();
      expect(prepareEventForSerialization(delivered, 'match-broadcast')).toBe(
        delivered,
      );
    },
  );

  it('formats the shot in plain words without the number it needed', () => {
    const delivered = filter(event, PLAYER_B, sees('target'));
    if (!delivered) throw new Error('Known target lost its attack result');
    expect(formatEvent(delivered).text).toBe(
      'Attack HIT (rolled 8): 7 damage to Nose',
    );
  });

  it('retains the full result for a known shooter and withholds it if neither is known', () => {
    expect(filter(event, PLAYER_A, sees())).toBe(event);
    expect(filter(event, OBSERVER, sees('shooter'))).toBe(event);
    expect(filter(event, OBSERVER, sees('shooter', 'target'))).toBe(event);
    expect(filter(event, OBSERVER, sees())).toBeNull();
    expect(filter(event, PLAYER_B, sees())?.payload).toEqual(publicShot);
  });

  it('removes the hidden actor’s side from damage and destruction too', () => {
    for (const result of [
      damageEvent(aeroDamage({ sourceUnitId: 'shooter' }), 'shooter'),
      destroyedEvent(
        { unitId: 'target', cause: 'damage', killerUnitId: 'shooter' },
        'shooter',
      ),
    ]) {
      const delivered = filter(
        { ...result, side: GameSide.Player },
        OBSERVER,
        sees('target'),
      );
      expect(delivered?.payload).toMatchObject({ unitId: 'target' });
      expect(delivered?.actorId).toBeUndefined();
      expect(delivered?.side).toBeUndefined();
    }
    const targetActor = {
      ...damageEvent(aeroDamage({ sourceUnitId: 'shooter' })),
      side: GameSide.Opponent,
    };
    expect(filter(targetActor, OBSERVER, sees('target'))?.side).toBe(
      GameSide.Opponent,
    );
  });
});

describe('AMSInterception: the defender never learns a hidden shooter', () => {
  const event = makeEvent(
    GameEventType.AMSInterception,
    {
      defenderId: 'target',
      targetId: 'target',
      attackerId: 'shooter',
      incomingWeaponId: 'lrm-20-1',
      amsWeaponId: 'ams-1',
      resolution: 'cluster-table',
      incomingProjectiles: 12,
      projectilesIntercepted: 4,
      projectilesRemaining: 8,
      ammoConsumed: 1,
      roll: [3, 5],
      clusterRoll: 8,
      clusterModifier: -4,
      modifiedClusterRoll: 6,
      ammoBinId: 'ams-bin',
      ammoRemaining: 11,
    },
    'target',
  );

  it('keeps only what the defending unit did', () => {
    const delivered = filter(event, PLAYER_B, sees('target'));
    expect(delivered?.payload).toEqual({
      defenderId: 'target',
      targetId: 'target',
      amsWeaponId: 'ams-1',
      projectilesIntercepted: 4,
      ammoConsumed: 1,
      roll: [3, 5],
      ammoBinId: 'ams-bin',
      ammoRemaining: 11,
    });
    expect(delivered?.actorId).toBe('target');
    if (!delivered) throw new Error('Defender lost its interception');
    expect(formatEvent(delivered).text).toBe('Shot down 4 missiles');
  });

  it('is unchanged once the shooter is seen, and withheld from a stranger', () => {
    expect(filter(event, PLAYER_B, sees('target', 'shooter'))).toBe(event);
    expect(filter(event, OBSERVER, sees())).toBeNull();
    expect(formatEvent(event).text).toBe('Shot down 4 of 12 missiles');
  });
});

describe('Any other event that names a hidden shooter', () => {
  it('tells the unit that took a critical hit, without naming the shooter', () => {
    const event = createCriticalHitEvent({
      gameId: 'game',
      sequence: 1,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      unitId: 'target',
      location: 'CT',
      sourceUnitId: 'shooter',
      count: 1,
    });
    expect(event.actorId).toBe('shooter');
    const unnamed = filter(event, PLAYER_B, sees('target'));
    expect(unnamed?.payload).toEqual({
      unitId: 'target',
      location: 'CT',
      count: 1,
    });
    expect(JSON.stringify(unnamed)).not.toContain('shooter');
    expect(filter(event, PLAYER_B, sees('target', 'shooter'))).toBe(event);
  });

  it('withholds a stealth modifier the hidden shooter suffered', () => {
    const event = makeEvent(
      GameEventType.MimeticBonus,
      { unitId: 'target', attackerId: 'shooter', toHitBonus: 2 },
      'target',
    );
    expect(filter(event, PLAYER_B, sees('target'))).toBeNull();
    expect(filter(event, PLAYER_B, sees('target', 'shooter'))).toBe(event);
  });
});

describe('DamageApplied: hidden target never reveals rich native state', () => {
  const event = damageEvent(
    aeroDamage({ sourceUnitId: 'shooter', attackId: 'atk-1' }),
  );

  it('shooter owner who cannot see the target gets the hit without aerospace state', () => {
    const delivered = filter(event, PLAYER_A, sees('shooter'));
    const keys = payloadKeys(delivered);
    for (const key of RICH_KEYS) expect(keys).not.toContain(key);
    expect(delivered?.payload).toEqual({
      unitId: 'target',
      location: 'nose',
      damage: 7,
      armorRemaining: 13,
      structureRemaining: 6,
      locationDestroyed: false,
      criticals: ['avionics'],
      sourceUnitId: 'shooter',
      attackId: 'atk-1',
    });
  });

  it('a third-party observer who sees only the shooter gets no aerospace state', () => {
    const keys = payloadKeys(filter(event, OBSERVER, sees('shooter')));
    for (const key of RICH_KEYS) expect(keys).not.toContain(key);
    expect(keys).toContain('sourceUnitId');
  });

  it('shooter owner keeps shot feedback even when an injected LOS check omits own units', () => {
    const delivered = filter(event, PLAYER_A, sees());
    const keys = payloadKeys(delivered);
    for (const key of RICH_KEYS) expect(keys).not.toContain(key);
    expect(delivered?.payload).toMatchObject({ damage: 7, location: 'nose' });
  });

  it('drops unknown future family keys on the hidden-target arm, not just named ones', () => {
    const future = damageEvent({
      ...aeroDamage({ sourceUnitId: 'shooter' }),
      protoMechState: { torso: 3 },
    } as IDamageAppliedPayload);
    const keys = payloadKeys(filter(future, PLAYER_A, sees('shooter')));
    expect(keys).not.toContain('protoMechState');
  });

  it('hidden target and hidden shooter deliver nothing', () => {
    expect(filter(event, OBSERVER, sees())).toBeNull();
  });
});

describe('DamageApplied: owned or visible target never leaks a hidden source', () => {
  const event = damageEvent(
    aeroDamage({ sourceUnitId: 'shooter', attackId: 'atk-1' }),
  );

  it('target owner keeps own aerospace state but loses the hidden shooter id', () => {
    const delivered = filter(event, PLAYER_B, sees('target'));
    const keys = payloadKeys(delivered);
    for (const key of CREDIT_KEYS) expect(keys).not.toContain(key);
    expect(delivered?.payload).toMatchObject({
      aerospaceState: aeroState(),
      damage: 7,
    });
    expect(delivered?.actorId).not.toBe('shooter');
  });

  it('an observer who sees the target but not the shooter loses the source id', () => {
    const delivered = filter(event, OBSERVER, sees('target'));
    const keys = payloadKeys(delivered);
    for (const key of CREDIT_KEYS) expect(keys).not.toContain(key);
    expect(keys).toContain('aerospaceState');
  });

  it('strips an actorId that names the hidden shooter', () => {
    const shooterActor = damageEvent(
      aeroDamage({ sourceUnitId: 'shooter' }),
      'shooter',
    );
    const delivered = filter(shooterActor, PLAYER_B, sees('target'));
    expect(delivered).not.toBeNull();
    expect(delivered?.actorId).toBeUndefined();
    expect(JSON.stringify(delivered)).not.toContain('shooter');
  });

  it('a visible shooter keeps the event identical', () => {
    expect(filter(event, PLAYER_B, sees('target', 'shooter'))).toBe(event);
    expect(filter(event, OBSERVER, sees('target', 'shooter'))).toBe(event);
  });

  it('redirected cover damage hides the shooter from the cover owner', () => {
    const cover = damageEvent({
      ...MECH_DAMAGE,
      unitId: 'cover',
      sourceUnitId: 'shooter',
    });
    const delivered = filter(cover, PLAYER_B, sees('cover', 'target'));
    expect(delivered?.payload).toEqual({ ...MECH_DAMAGE, unitId: 'cover' });
  });
});

describe('DamageApplied: legacy and audience controls', () => {
  it('legacy BattleMech damage without a source is unchanged for owners and visible observers', () => {
    const event = damageEvent(MECH_DAMAGE);
    expect(filter(event, PLAYER_B, sees('target'))).toBe(event);
    expect(filter(event, OBSERVER, sees('target'))).toBe(event);
    expect(filter(event, OBSERVER, sees('shooter'))).toBeNull();
  });

  it('legacy BattleMech hidden-target shot keeps every field for the shooter', () => {
    const event = damageEvent({ ...MECH_DAMAGE, sourceUnitId: 'shooter' });
    expect(filter(event, PLAYER_A, sees('shooter'))).toBe(event);
  });

  it('fog off returns the full event to every audience', () => {
    const event = damageEvent(aeroDamage({ sourceUnitId: 'shooter' }));
    const state = makeState();
    for (const playerId of [PLAYER_A, PLAYER_B, OBSERVER]) {
      expect(
        filterEventForPlayer(event, playerId, state, {
          fogOfWar: false,
          canSeeUnit: sees(),
        }),
      ).toBe(event);
    }
    expect(filterEventForSpectator(event, state, { fogOfWar: false })).toBe(
      event,
    );
  });

  it('a fog-on spectator receives nothing', () => {
    const event = damageEvent(aeroDamage({ sourceUnitId: 'shooter' }));
    expect(
      filterEventForSpectator(event, makeState(), { fogOfWar: true }),
    ).toBeNull();
  });
});

describe('UnitDestroyed: hidden killer never reaches a viewer', () => {
  const killed = destroyedEvent(
    { unitId: 'target', cause: 'ct_destroyed', killerUnitId: 'shooter' },
    'target',
  );

  it('the destroyed unit owner keeps the cause but loses a hidden killer', () => {
    const delivered = filter(killed, PLAYER_B, sees('target'));
    expect(delivered?.payload).toEqual({
      unitId: 'target',
      cause: 'ct_destroyed',
    });
  });

  it('an observer who sees the wreck but not the killer loses the killer', () => {
    const delivered = filter(killed, OBSERVER, sees('target'));
    expect(delivered?.payload).toEqual({
      unitId: 'target',
      cause: 'ct_destroyed',
    });
  });

  it('a visible or owned killer keeps the event identical', () => {
    expect(filter(killed, PLAYER_B, sees('target', 'shooter'))).toBe(killed);
    expect(filter(killed, PLAYER_A, sees('target'))).toBe(killed);
  });

  it('killer-as-actor events are judged by the destroyed unit, not the killer', () => {
    // Runner physical-attack shape: actorId names the killer.
    const runnerShape = destroyedEvent(
      {
        unitId: 'target',
        cause: 'impossible_displacement',
        killerUnitId: 'shooter',
      },
      'shooter',
    );
    const owner = filter(runnerShape, PLAYER_B, sees('target'));
    expect(owner?.payload).toEqual({
      unitId: 'target',
      cause: 'impossible_displacement',
    });
    expect(owner?.actorId).toBeUndefined();

    const hidden = filter(runnerShape, OBSERVER, sees());
    expect(hidden?.payload).toEqual({ unitId: 'target' });
    expect(JSON.stringify(hidden)).not.toContain('shooter');
  });

  it('legacy destruction without a killer is unchanged; hidden wreck stays id-only', () => {
    const legacy = destroyedEvent(
      { unitId: 'target', cause: 'damage' },
      'target',
    );
    expect(filter(legacy, PLAYER_B, sees('target'))).toBe(legacy);
    expect(filter(legacy, OBSERVER, sees('target'))).toBe(legacy);
    expect(filter(legacy, OBSERVER, sees())?.payload).toEqual({
      unitId: 'target',
    });
  });
});

describe('redaction contracts', () => {
  it('is deterministic across rerenders and never mutates the input', () => {
    const event = damageEvent(
      aeroDamage({ sourceUnitId: 'shooter', attackId: 'atk-1' }),
    );
    const before = JSON.stringify(event);
    const cache = new FogOfWarVisibilityCache();
    const state = makeState();
    const run = (playerId: string, see: SeeFn) =>
      filterEventForPlayer(event, playerId, state, {
        fogOfWar: true,
        cache,
        canSeeUnit: see,
      });
    const first = [
      run(PLAYER_A, sees('shooter')),
      run(PLAYER_B, sees('target')),
    ];
    const second = [
      run(PLAYER_A, sees('shooter')),
      run(PLAYER_B, sees('target')),
    ];
    expect(second).toEqual(first);
    expect(JSON.stringify(event)).toBe(before);
  });

  it('every redacted legacy-shaped payload still satisfies the wire schema', () => {
    const cases: [IGameEvent, string, SeeFn][] = [
      [
        damageEvent({ ...MECH_DAMAGE, sourceUnitId: 'shooter', attackId: 'a' }),
        PLAYER_B,
        sees('target'),
      ],
      [
        destroyedEvent(
          { unitId: 'target', cause: 'damage', killerUnitId: 'shooter' },
          'shooter',
        ),
        PLAYER_B,
        sees('target'),
      ],
      [
        destroyedEvent(
          { unitId: 'target', cause: 'damage', killerUnitId: 'shooter' },
          'shooter',
        ),
        OBSERVER,
        sees(),
      ],
    ];
    for (const [event, playerId, see] of cases) {
      const delivered = filter(event, playerId, see);
      expect(delivered).not.toBeNull();
      expect(() =>
        parseCombatPayload(event.type, delivered?.payload),
      ).not.toThrow();
    }
  });
});
