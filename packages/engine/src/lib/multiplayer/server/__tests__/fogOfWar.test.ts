import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type GameEventPayload,
  type IAttackResolvedPayload,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { classifyGameEventVisibility } from '@/utils/gameplay/gameEventVisibility';
import { canPlayerSeeUnit } from '@/utils/gameplay/visibility';

import { filterEventForPlayer, FogOfWarVisibilityCache } from '../fogOfWar';

const PLAYER_A = 'pid_a';
const PLAYER_B = 'pid_b';

// The broadcast budget below is a wall-clock assertion. A multi-worker unit
// shard measures CPU contention rather than the filter (CI run 41856478801:
// 18.7 ms against a 15 ms budget under 4 workers), so it is asserted only where
// a perf lane pins it: SIMULATION_PERF_ASSERTIONS=true (the Simulation Checks
// "wall-clock budgets" step, the nightly perf job, `npm run test:perf-sensitive`)
// or an explicit FOG_OF_WAR_BROADCAST_BUDGET_MS. Same pattern as the simulation
// integration suites; the filtering itself is still asserted in every run.
const BROADCAST_BUDGET_MS =
  Number(process.env.FOG_OF_WAR_BROADCAST_BUDGET_MS) || 15;
const assertPerfBudgets = process.env.SIMULATION_PERF_ASSERTIONS === 'true';
const assertBroadcastBudget =
  Boolean(process.env.FOG_OF_WAR_BROADCAST_BUDGET_MS) || assertPerfBudgets;
// The direct-check test asserts nothing but its budget, so outside a perf lane
// it reports skipped rather than passing with no assertions.
const perfIt = assertPerfBudgets ? it : it.skip;

type TestCanSeeUnit = (
  playerId: string,
  unitId: string,
  state: IGameState,
) => boolean;

type TestState = IGameState & {
  readonly sideOwners: Partial<Record<GameSide, string>>;
};

function makeUnit(
  id: string,
  side: GameSide,
  position = { q: 0, r: 0 },
): IUnitGameState {
  return {
    id,
    side,
    position,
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

function makeState(): TestState {
  return {
    gameId: 'game-fog',
    status: GameStatus.Active,
    turn: 4,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: {
      attacker: makeUnit('attacker', GameSide.Player),
      target: makeUnit('target', GameSide.Opponent, { q: 6, r: 0 }),
      scout: makeUnit('scout', GameSide.Opponent, { q: 2, r: 0 }),
    },
    turnEvents: [],
    sideOwners: {
      [GameSide.Player]: PLAYER_A,
      [GameSide.Opponent]: PLAYER_B,
    },
  };
}

function makeEvent(
  type: GameEventType,
  payload: GameEventPayload,
  actorId?: string,
): IGameEvent {
  return {
    id: `evt-${type}`,
    gameId: 'game-fog',
    sequence: 10,
    timestamp: '2026-04-30T00:00:00.000Z',
    type,
    turn: 4,
    phase: GamePhase.WeaponAttack,
    actorId,
    payload,
  };
}

function movementDeclaredEvent(unitId: string): IGameEvent {
  return makeEvent(
    GameEventType.MovementDeclared,
    {
      unitId,
      from: { q: 0, r: 0 },
      to: { q: 1, r: 0 },
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 1,
      heatGenerated: 0,
    },
    unitId,
  );
}

function movementLockedEvent(unitId: string): IGameEvent {
  return makeEvent(GameEventType.MovementLocked, { unitId }, unitId);
}

function heatGeneratedEvent(unitId: string): IGameEvent {
  return makeEvent(
    GameEventType.HeatGenerated,
    {
      unitId,
      amount: 4,
      source: 'movement',
      newTotal: 4,
    },
    unitId,
  );
}

function attackResolvedEvent(
  payload: Partial<IAttackResolvedPayload> = {},
): IGameEvent {
  return makeEvent(
    GameEventType.AttackResolved,
    {
      attackerId: 'attacker',
      targetId: 'target',
      weaponId: 'medium-laser-1',
      roll: 8,
      toHitNumber: 7,
      hit: true,
      location: 'center_torso',
      damage: 5,
      heat: 3,
      attackerArc: 'front',
      ammoBinId: null,
      rolls: [3, 5, 2, 6],
      ...payload,
    },
    payload.attackerId ?? 'attacker',
  );
}

function unitDestroyedEvent(unitId: string): IGameEvent {
  return makeEvent(
    GameEventType.UnitDestroyed,
    {
      unitId,
      cause: 'damage',
      killerUnitId: 'attacker',
    },
    unitId,
  );
}

function assertDelivered(
  event: ReturnType<typeof filterEventForPlayer>,
): asserts event is NonNullable<ReturnType<typeof filterEventForPlayer>> {
  expect(event).not.toBeNull();
}

describe('fog-of-war event filtering', () => {
  it('classifies representative existing event types', () => {
    expect(
      classifyGameEventVisibility({ type: GameEventType.PhaseChanged }),
    ).toBe('public');
    expect(
      classifyGameEventVisibility({ type: GameEventType.MovementDeclared }),
    ).toBe('actor-only');
    expect(
      classifyGameEventVisibility({
        type: GameEventType.MovementEnhancementActivated,
      }),
    ).toBe('actor-only');
    // Like the links of the opening, which fog leaves to their owner.
    expect(
      classifyGameEventVisibility({ type: GameEventType.C3NetworkChosen }),
    ).toBe('actor-only');
    expect(
      classifyGameEventVisibility({ type: GameEventType.MovementLocked }),
    ).toBe('observer-visible');
    expect(
      classifyGameEventVisibility({ type: GameEventType.AttacksRevealed }),
    ).toBe('public');
    expect(
      classifyGameEventVisibility({ type: GameEventType.AttackResolved }),
    ).toBe('target-visible');
  });

  it('returns the original event when fog is disabled', () => {
    const state = makeState();
    const event = movementLockedEvent('attacker');
    const canSeeUnit: TestCanSeeUnit = () => false;

    const filtered = filterEventForPlayer(event, PLAYER_B, state, {
      fogOfWar: false,
      canSeeUnit,
    });

    expect(filtered).toBe(event);
  });

  it('delivers actor-only events to the actor owner and skips observers', () => {
    const state = makeState();
    const event = movementDeclaredEvent('attacker');

    expect(
      filterEventForPlayer(event, PLAYER_A, state, { fogOfWar: true }),
    ).toBe(event);
    expect(
      filterEventForPlayer(event, PLAYER_B, state, { fogOfWar: true }),
    ).toBeNull();
  });

  it('delivers observer-visible movement when LOS exists and skips when hidden', () => {
    const state = makeState();
    const event = movementLockedEvent('attacker');
    const canSeeUnit: TestCanSeeUnit = (_playerId, unitId) => {
      return unitId === 'attacker';
    };

    expect(
      filterEventForPlayer(event, PLAYER_B, state, {
        fogOfWar: true,
        canSeeUnit,
      }),
    ).toBe(event);

    const hiddenCanSeeUnit: TestCanSeeUnit = () => false;

    expect(
      filterEventForPlayer(event, PLAYER_B, state, {
        fogOfWar: true,
        canSeeUnit: hiddenCanSeeUnit,
      }),
    ).toBeNull();
  });

  it('skips hidden enemy heat events', () => {
    const state = makeState();
    const event = heatGeneratedEvent('attacker');
    const canSeeUnit: TestCanSeeUnit = () => false;

    expect(
      filterEventForPlayer(event, PLAYER_B, state, {
        fogOfWar: true,
        canSeeUnit,
      }),
    ).toBeNull();
  });

  it('redacts a hidden attacker from the target owner attack resolution', () => {
    const state = makeState();
    const event = attackResolvedEvent();
    const canSeeUnit: TestCanSeeUnit = (_playerId, unitId) => {
      return unitId === 'target';
    };

    const filtered = filterEventForPlayer(event, PLAYER_B, state, {
      fogOfWar: true,
      canSeeUnit,
    });

    assertDelivered(filtered);
    expect(filtered).not.toBe(event);
    expect(filtered.actorId).toBeUndefined();
    expect(filtered.payload).toEqual({
      targetId: 'target',
      roll: 8,
      hit: true,
      location: 'center_torso',
      damage: 5,
      rolls: [3, 5, 2, 6],
    });
    expect('attackerId' in filtered.payload).toBe(false);
    expect('weaponId' in filtered.payload).toBe(false);
    expect('toHitNumber' in filtered.payload).toBe(false);
  });

  it('delivers full attack detail to the attacker owner', () => {
    const state = makeState();
    const event = attackResolvedEvent();
    const canSeeUnit: TestCanSeeUnit = () => false;

    expect(
      filterEventForPlayer(event, PLAYER_A, state, {
        fogOfWar: true,
        canSeeUnit,
      }),
    ).toBe(event);
  });

  it('tells nothing when a unit the viewer does not know is destroyed', () => {
    const event = unitDestroyedEvent('attacker');
    const seeing = (seen: boolean) =>
      filterEventForPlayer(event, PLAYER_B, makeState(), {
        fogOfWar: true,
        canSeeUnit: () => seen,
      });

    expect(seeing(false)).toBeNull();
    expect(seeing(true)).toBe(event);
  });

  it('caches repeated LOS checks for the same player/unit/state turn', () => {
    const state = makeState();
    const cache = new FogOfWarVisibilityCache();
    const event = heatGeneratedEvent('attacker');
    let checks = 0;
    const canSeeUnit: TestCanSeeUnit = () => {
      checks += 1;
      return true;
    };

    expect(
      filterEventForPlayer(event, PLAYER_B, state, {
        fogOfWar: true,
        cache,
        canSeeUnit,
      }),
    ).toBe(event);
    expect(
      filterEventForPlayer(event, PLAYER_B, state, {
        fogOfWar: true,
        cache,
        canSeeUnit,
      }),
    ).toBe(event);

    expect(checks).toBe(1);
    expect(cache.size).toBe(1);
  });

  it('invalidates cached LOS for a unit when movement is filtered', () => {
    const state = makeState();
    const cache = new FogOfWarVisibilityCache();
    let visible = true;
    let checks = 0;
    const canSeeUnit: TestCanSeeUnit = () => {
      checks += 1;
      return visible;
    };

    expect(
      filterEventForPlayer(heatGeneratedEvent('attacker'), PLAYER_B, state, {
        fogOfWar: true,
        cache,
        canSeeUnit,
      }),
    ).not.toBeNull();

    visible = false;

    expect(
      filterEventForPlayer(movementLockedEvent('attacker'), PLAYER_B, state, {
        fogOfWar: true,
        cache,
        canSeeUnit,
      }),
    ).toBeNull();
    expect(checks).toBe(2);
  });

  it('keeps cached filtering for eight players and thirty-two units under the broadcast budget', () => {
    const units: Record<string, IUnitGameState> = {};
    const playerIds = Array.from({ length: 8 }, (_, i) => `pid_${i}`);
    for (let i = 0; i < 32; i += 1) {
      units[`unit-${i}`] = makeUnit(
        `unit-${i}`,
        i % 2 === 0 ? GameSide.Player : GameSide.Opponent,
        { q: i, r: -i },
      );
    }
    const state: TestState = {
      ...makeState(),
      units,
      sideOwners: {
        [GameSide.Player]: PLAYER_A,
        [GameSide.Opponent]: PLAYER_B,
      },
    };
    const cache = new FogOfWarVisibilityCache();
    const events = Array.from({ length: 32 }, (_, i) =>
      heatGeneratedEvent(`unit-${i}`),
    );
    const canSeeUnit: TestCanSeeUnit = (_playerId, unitId) => {
      return Number(unitId.split('-')[1]) % 2 === 0;
    };

    let delivered = 0;
    const start = performance.now();
    for (const playerId of playerIds) {
      for (const event of events) {
        const filtered = filterEventForPlayer(event, playerId, state, {
          fogOfWar: true,
          cache,
          canSeeUnit,
        });
        if (filtered !== null) delivered += 1;
      }
    }
    const elapsedMs = performance.now() - start;

    // Functional: none of the eight players owns a side, so each is an observer
    // and receives exactly the heat events of the sixteen units it can see.
    expect(delivered).toBe(playerIds.length * 16);

    // Budget: 15 ms (consistently 6-8 ms on an idle runner), asserted only in a
    // perf lane; see the note at the top of the file.
    if (assertBroadcastBudget)
      expect(elapsedMs).toBeLessThan(BROADCAST_BUDGET_MS);
  });

  perfIt(
    'keeps direct visibility checks below the sub-millisecond target',
    () => {
      const state = makeState();
      const iterations = 256;

      const start = performance.now();
      for (let index = 0; index < iterations; index += 1) {
        canPlayerSeeUnit(PLAYER_A, index % 2 === 0 ? 'target' : 'scout', state);
      }
      const elapsedMs = performance.now() - start;

      expect(elapsedMs / iterations).toBeLessThan(1);
    },
  );
});

describe('vehicles that shed iNarc pods', () => {
  const only = (...known: readonly string[]) => ({
    fogOfWar: true,
    canSeeUnit: (_player: string, unitId: string) => known.includes(unitId),
  });

  it.each([GameEventType.PhaseChanged, GameEventType.TurnStarted])(
    'are left out of %s for a viewer who cannot see them',
    (type) => {
      const phases = {
        fromPhase: GamePhase.End,
        toPhase: GamePhase.Initiative,
      };
      const event = makeEvent(type, {
        ...phases,
        sweptINarcPods: ['attacker', 'target', 'scout'],
      });
      const seen = (...known: readonly string[]) =>
        filterEventForPlayer(event, PLAYER_A, makeState(), only(...known))
          ?.payload;

      expect(seen('scout')).toEqual({
        ...phases,
        sweptINarcPods: ['attacker', 'scout'],
      });
      const theirs = makeEvent(type, { ...phases, sweptINarcPods: ['target'] });
      expect(
        filterEventForPlayer(theirs, PLAYER_A, makeState(), only())?.payload,
      ).toEqual(phases);
      expect(seen('scout', 'target')).toBe(event.payload);
    },
  );
});

describe('the reveal of locked attacks', () => {
  const reveal = (attackCount: number) =>
    makeEvent(GameEventType.AttacksRevealed, {
      unitIds: ['attacker', 'scout', 'target'],
      attackCount,
    });
  const seen = (event: IGameEvent, ...known: readonly string[]) =>
    filterEventForPlayer(event, PLAYER_A, makeState(), {
      fogOfWar: true,
      canSeeUnit: (_player, unitId) => known.includes(unitId),
    });

  it('is whole for a viewer who knows every unit in it', () => {
    const event = reveal(3);
    expect(seen(event, 'scout', 'target')).toBe(event);
  });

  it('is left out when its count may include a hidden attacker', () => {
    expect(seen(reveal(3), 'scout')).toBeNull();
    expect(seen(reveal(1))).toBeNull();
  });

  it('lists only known units when no attack was declared', () => {
    expect(seen(reveal(0), 'scout')?.payload).toEqual({
      unitIds: ['attacker', 'scout'],
      attackCount: 0,
    });
  });
});
