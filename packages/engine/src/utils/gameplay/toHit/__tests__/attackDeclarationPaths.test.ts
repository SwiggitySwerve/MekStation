/**
 * A declared ranged attack keeps its to-hit number through projection, the
 * player, both computer-player paths, resolution and event replay.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek`): `TargetRoll.java:328-338`, `RangeType.java:70-115`,
 * `ComputeAttackerToHitMods.java:423-451`, `LosEffects.java:1142-1157` and
 * `ComputeTerrainMods.java:154-155,283-291`. MekStation defaults keep
 * BattleMech +1 per wound and hull-down +2 replacing +1 partial cover
 * (`docs/CAMPAIGN-HOUSE-RULES.md`).
 */
import { describe, expect, it } from '@jest/globals';

import type {
  IAttackEvent,
  IRetreatEvent,
} from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  ICombatRangeHex,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { runAttackPhase } from '@/engine/GameEngine.phases';
import { applyInteractiveSessionAttack } from '@/engine/InteractiveSession.actions';
import { deriveCommittedAttackProjection } from '@/engine/InteractiveSession.actions.attackProjection';
import {
  runInteractiveSessionAITurn,
  type IInteractiveSessionAIContext,
} from '@/engine/InteractiveSession.ai';
import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  RangeBracket,
  TerrainType,
} from '@/types/gameplay';
import { HISTORICAL_RANGED_RULES } from '@/types/gameplay/HouseRules';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';
import {
  HISTORICAL_BATTLE_SOURCE,
  reviewBattleRules,
} from '@/utils/gameplay/battleOpening';
import { createPilotHitEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareAttack,
  declareMovement,
  hydrateGameSessionFromEvents,
  lockMovement,
  resolveAllAttacks,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

function makeMediumLaser(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function makeLargeLaser(id: string): IWeapon {
  return {
    id,
    name: 'Large Laser',
    shortRange: 5,
    mediumRange: 10,
    longRange: 15,
    damage: 8,
    heat: 8,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function makePpc(id: string): IWeapon {
  return {
    id,
    name: 'PPC',
    shortRange: 6,
    mediumRange: 12,
    longRange: 18,
    damage: 10,
    heat: 10,
    minRange: 3,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function makeGrid(
  radius: number,
  edits: ReadonlyArray<{
    readonly coord: IHexCoordinate;
    readonly elevation?: number;
    readonly terrain?: string;
  }> = [],
): IHexGrid {
  const base = createHexGrid({ radius });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const edit of edits) {
    const key = coordToKey(edit.coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, {
      ...existing,
      ...(edit.elevation !== undefined ? { elevation: edit.elevation } : {}),
      ...(edit.terrain !== undefined ? { terrain: edit.terrain } : {}),
    });
  }
  return { config: base.config, hexes };
}

interface IUnitPlacement {
  readonly id: string;
  readonly position: IHexCoordinate;
  readonly facing?: Facing;
  readonly hullDown?: boolean;
  readonly pilotWounds?: number;
}

const BASE_UNITS: readonly IGameUnit[] = [
  {
    id: 'opponent-1',
    name: 'Wolverine',
    side: GameSide.Opponent,
    unitRef: 'wolverine',
    pilotRef: 'pilot-a',
    gunnery: 4,
    piloting: 5,
    unitType: UnitType.BATTLEMECH,
  },
  {
    id: 'player-1',
    name: 'Shadow Hawk',
    side: GameSide.Player,
    unitRef: 'shadow-hawk',
    pilotRef: 'pilot-t',
    gunnery: 4,
    piloting: 5,
    unitType: UnitType.BATTLEMECH,
  },
];

function buildWeaponAttackSession(options: {
  readonly houseRules?: IGameSession['config']['houseRules'];
  readonly placements: readonly IUnitPlacement[];
  readonly mapRadius?: number;
}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: options.mapRadius ?? 8,
      turnLimit: 30,
      victoryConditions: ['elimination'],
      optionalRules: [],
      ...(options.houseRules && { houseRules: options.houseRules, seed: 91 }),
    },
    BASE_UNITS,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // T1 Movement

  for (const placement of options.placements) {
    const current = session.currentState.units[placement.id];
    const facing = placement.facing ?? Facing.North;
    session = declareMovement(
      session,
      placement.id,
      current.position,
      placement.position,
      facing,
      MovementType.Stationary,
      0,
      0,
      [placement.position],
      {
        hexesMoved: 0,
        ...(placement.hullDown ? { hullDownEntryAttempt: true } : {}),
      },
    );
    session = lockMovement(session, placement.id);
    if (placement.pilotWounds && placement.pilotWounds > 0) {
      session = appendEvent(
        session,
        createPilotHitEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: session.currentState.turn,
          phase: session.currentState.phase,
          unitId: placement.id,
          wounds: placement.pilotWounds,
          totalWounds: placement.pilotWounds,
          source: 'head_hit',
          consciousnessCheckRequired: false,
        }),
      );
    }
  }

  session = advancePhase(session); // T1 WeaponAttack
  session = advancePhase(session); // T1 PhysicalAttack
  session = advancePhase(session); // T1 Heat
  session = advancePhase(session); // T1 End
  session = advancePhase(session); // T2 Initiative
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // T2 Movement
  session = advancePhase(session); // T2 WeaponAttack
  return session;
}

class ScriptedAttackBot extends BotPlayer {
  constructor(
    private readonly attackerId: string,
    private readonly attack: Omit<IAttackEvent['payload'], 'attackerId'>,
  ) {
    super(new SeededRandom(23));
  }

  override evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  override playAttackPhase(attacker: IAIUnitState): IAttackEvent | null {
    if (attacker.unitId !== this.attackerId) return null;
    return {
      type: GameEventType.AttackDeclared,
      payload: {
        attackerId: attacker.unitId,
        ...this.attack,
      },
    };
  }
}

function runLiveAI(
  initialSession: IGameSession,
  options: {
    readonly unitId: string;
    readonly grid: IHexGrid;
    readonly botPlayer: BotPlayer;
    readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  },
): IGameSession {
  let session = initialSession;
  const context: IInteractiveSessionAIContext = {
    side: GameSide.Opponent,
    getSession: () => session,
    setSession: (next) => {
      session = next;
    },
    appendAndPersistEvent: (event) => {
      session = appendEvent(session, event);
    },
    weaponsByUnit: options.weaponsByUnit,
    movementByUnit: new Map(),
    gunneryByUnit: new Map([['opponent-1', 4]]),
    pilotingByUnit: new Map(),
    tonnageByUnit: new Map(),
    grid: options.grid,
    botPlayer: options.botPlayer,
  };
  runInteractiveSessionAITurn(context, options.unitId);
  return session;
}

function fixedRoll(die1: number, die2: number) {
  const total = die1 + die2;
  return () => ({
    dice: [die1, die2] as const,
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  });
}

function deriveProjectionForSession(
  session: IGameSession,
  grid: IHexGrid,
  weaponsByUnit: Map<string, readonly IWeapon[]>,
  weaponIds: readonly string[],
  targetHex: IHexCoordinate,
): ICombatRangeHex {
  const weaponAttacks = buildWeaponAttacks(
    weaponIds,
    weaponsByUnit.get('opponent-1') ?? [],
    'opponent-1',
  );
  const projection = deriveCommittedAttackProjection({
    input: {
      session,
      weaponsByUnit,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weaponIds,
      grid,
      targetHex,
    },
    weaponAttacks,
    targetHex,
  });
  if (!projection) {
    throw new Error('Expected committed attack projection');
  }
  return projection;
}

/** The first matching declaration and the resolutions of the same turn. */
function extractRangedAttackEvents(input: {
  readonly events: readonly IGameEvent[];
  readonly fromIndex: number;
  readonly attackerId: string;
  readonly targetId: string;
}): {
  readonly declared?: IAttackDeclaredPayload;
  readonly resolved: readonly IAttackResolvedPayload[];
} {
  const later = input.events.slice(input.fromIndex);
  const event = later.find((candidate) => {
    if (candidate.type !== GameEventType.AttackDeclared) return false;
    const payload = candidate.payload as IAttackDeclaredPayload;
    return (
      payload.attackerId === input.attackerId &&
      payload.targetId === input.targetId
    );
  });
  if (!event) return { resolved: [] };
  return {
    declared: event.payload as IAttackDeclaredPayload,
    resolved: later
      .slice(later.indexOf(event) + 1)
      .filter(
        (candidate) =>
          candidate.turn === event.turn &&
          candidate.type === GameEventType.AttackResolved,
      )
      .map((candidate) => candidate.payload as IAttackResolvedPayload)
      .filter((payload) => payload.attackerId === input.attackerId),
  };
}

describe('ranged attack declaration paths', () => {
  it('continues the verified d5b4184e8 uncovered shot without rewriting the historical opening', () => {
    const placements = [
      {
        id: 'opponent-1',
        position: { q: 0, r: 0 },
        facing: Facing.Northeast,
        pilotWounds: 2,
      },
      {
        id: 'player-1',
        position: { q: 2, r: 0 },
        facing: Facing.Southwest,
        hullDown: true,
      },
    ];
    const historical = buildWeaponAttackSession({ placements });
    const current = buildWeaponAttackSession({
      placements,
      houseRules: {
        baseId: 'mekstation',
        baseVersion: 1,
        sourceRevision: 1,
        values: { rangedPenaltyPerWound: 1, hullDownCover: 'replace' },
      },
    });
    const bytes = JSON.stringify(historicalBattleEvents(historical.events));
    const events = JSON.parse(bytes);
    const attackerId = 'opponent-1',
      targetId = 'player-1';
    const weaponsByUnit = new Map([[attackerId, [makeMediumLaser('ml-1')]]]);
    const grid = makeGrid(8);
    for (const [original, toHitNumber, hit] of [
      [historical, 8, false],
      [current, 6, true],
    ] as const) {
      const session = hydrateGameSessionFromEvents(
        original.id,
        original === historical
          ? events
          : JSON.parse(JSON.stringify(original.events)),
        {
          continuation: true,
          verifiedSource:
            original === historical ? HISTORICAL_BATTLE_SOURCE : undefined,
        },
      );
      const declared = applyInteractiveSessionAttack({
        session,
        attackerId,
        targetId,
        weaponIds: ['ml-1'],
        weaponsByUnit,
        grid,
        targetHex: { q: 2, r: 0 },
      });
      const result = resolveAllAttacks(declared, fixedRoll(3, 4));
      const attack = extractRangedAttackEvents({
        events: result.events,
        fromIndex: session.events.length,
        attackerId,
        targetId,
      });
      expect(attack.declared).toMatchObject({ toHitNumber });
      expect(attack.resolved).toEqual([
        expect.objectContaining({ roll: 7, toHitNumber, hit }),
      ]);
      if (original === historical) {
        expect(JSON.stringify(result.events.slice(0, events.length))).toBe(
          bytes,
        );
        expect(declared.currentState.rangedRules).toBe(HISTORICAL_RANGED_RULES);
        expect(result.currentState.rangedRules).toBe(HISTORICAL_RANGED_RULES);
        expect(
          deriveProjectionForSession(result, grid, weaponsByUnit, ['ml-1'], {
            q: 2,
            r: 0,
          }),
        ).toMatchObject({
          toHitNumber: 8,
          targetHullDownModifier: 2,
        });
      }
    }
    expect(reviewBattleRules(events[0].payload)).toBe('Rules not recorded');
    expect(() =>
      hydrateGameSessionFromEvents(historical.id, events, {
        continuation: true,
      }),
    ).toThrow(/original build/);
    expect(() =>
      hydrateGameSessionFromEvents(historical.id, events, {
        continuation: true,
        verifiedSource: 'unverified',
      }),
    ).toThrow();
    expect(JSON.stringify(events)).toBe(bytes);
  });

  it.each<[0 | 1, 'replace' | 'stack', number, boolean]>([
    [1, 'replace', 8, false],
    [0, 'stack', 7, true],
  ])(
    'keeps %i and %s through a real player shot, AI estimate, declaration and resolution after recovery',
    (rangedPenaltyPerWound, hullDownCover, toHitNumber, hit) => {
      const grid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
      const original = buildWeaponAttackSession({
        mapRadius: 6,
        houseRules: {
          baseId: 'mekstation',
          baseVersion: 1,
          sourceRevision: 12,
          values: { rangedPenaltyPerWound, hullDownCover },
        },
        placements: [
          {
            id: 'opponent-1',
            position: { q: 0, r: 0 },
            facing: Facing.Northeast,
            pilotWounds: 2,
          },
          {
            id: 'player-1',
            position: { q: 2, r: 0 },
            facing: Facing.Southwest,
            hullDown: true,
          },
        ],
      });
      const session = hydrateGameSessionFromEvents(
        original.id,
        JSON.parse(JSON.stringify(original.events)),
      );
      const attackerId = 'opponent-1',
        targetId = 'player-1',
        weaponIds = ['ml-1'];
      const weapon = makeMediumLaser('ml-1');
      const weaponsByUnit = new Map([[attackerId, [weapon]]]);
      const targetHex = { q: 2, r: 0 };
      const projection = deriveProjectionForSession(
        session,
        grid,
        weaponsByUnit,
        weaponIds,
        targetHex,
      );
      expect(projection).toMatchObject({
        toHitNumber,
        targetPartialCover: true,
        targetHullDownModifier: 2,
        targetCoverModifier: hullDownCover === 'stack' ? 1 : 0,
      });
      const attacker = toAIUnitState(
        session.currentState.units[attackerId],
        [weapon],
        4,
      );
      const target = toAIUnitState(session.currentState.units[targetId], [], 4);
      const shooter = withAttackSight(attacker, [target], grid, session);
      expect(
        estimateAIAttackToHit(shooter, target, { grid, weapon }),
      ).toMatchObject({ finalToHit: toHitNumber, impossible: false });
      for (const declared of [
        // Check the raw result before projection enrichment can mask a lost rule.
        declareAttack(
          session,
          attackerId,
          targetId,
          buildWeaponAttacks(weaponIds, [weapon], attackerId),
          2,
          RangeBracket.Short,
          undefined,
          targetHex,
          true,
          [],
          undefined,
          undefined,
          undefined,
          [weapon],
          grid,
        ),
        applyInteractiveSessionAttack({
          session,
          weaponsByUnit,
          attackerId,
          targetId,
          weaponIds,
          grid,
          targetHex,
        }),
        runLiveAI(session, {
          unitId: attackerId,
          grid,
          weaponsByUnit,
          botPlayer: new BotPlayer(new SeededRandom(23)),
        }),
      ]) {
        const resolved = resolveAllAttacks(declared, fixedRoll(3, 4));
        const attack = extractRangedAttackEvents({
          events: resolved.events,
          fromIndex: session.events.length,
          attackerId,
          targetId,
        });
        expect(attack.declared).toMatchObject({ toHitNumber });
        expect(attack.resolved).toEqual([
          expect.objectContaining({ toHitNumber, hit, roll: 7 }),
        ]);
      }
    },
  );

  it('gives every declaration path the same number with covered hull-down, uncovered hull-down and partial cover alone', () => {
    const coverGrid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
    const clearGrid = makeGrid(6);
    const build = (hullDown: boolean) =>
      buildWeaponAttackSession({
        mapRadius: 6,
        placements: [
          {
            id: 'opponent-1',
            position: { q: 0, r: 0 },
            facing: Facing.Northeast,
            pilotWounds: 2,
          },
          {
            id: 'player-1',
            position: { q: 2, r: 0 },
            facing: Facing.Southwest,
            hullDown,
          },
        ],
      });
    const session = build(true);
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const bot = () =>
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ml-1'],
      });
    const compact = (from: IGameSession, grid: IHexGrid) =>
      runAttackPhase(
        from,
        bot(),
        weaponsByUnit,
        new Map([['opponent-1', 4]]),
        grid,
      );
    const resolvedNumber = (from: IGameSession, declared: IGameSession) =>
      extractRangedAttackEvents({
        events: resolveAllAttacks(declared, fixedRoll(3, 4)).events,
        fromIndex: from.events.length,
        attackerId: 'opponent-1',
        targetId: 'player-1',
      }).resolved.map((attack) => attack.toHitNumber);

    expect(
      resolvedNumber(
        session,
        applyInteractiveSessionAttack({
          session,
          weaponsByUnit,
          attackerId: 'opponent-1',
          targetId: 'player-1',
          weaponIds: ['ml-1'],
          grid: coverGrid,
          targetHex: { q: 2, r: 0 },
        }),
      ),
    ).toEqual([8]);
    expect(
      resolvedNumber(
        session,
        runLiveAI(session, {
          unitId: 'opponent-1',
          grid: coverGrid,
          weaponsByUnit,
          botPlayer: bot(),
        }),
      ),
    ).toEqual([8]);
    expect(resolvedNumber(session, compact(session, coverGrid))).toEqual([8]);
    // Without cover, hull-down adds nothing.
    expect(resolvedNumber(session, compact(session, clearGrid))).toEqual([6]);
    // Partial cover without hull-down adds 1.
    const standing = build(false);
    expect(resolvedNumber(standing, compact(standing, coverGrid))).toEqual([7]);
  });

  it('gives each weapon of a volley its own range and minimum-range number', () => {
    const grid = makeGrid(8);
    const volley = (
      targetQ: number,
      weapons: readonly IWeapon[],
    ): Record<string, number> => {
      const session = buildWeaponAttackSession({
        placements: [
          {
            id: 'opponent-1',
            position: { q: 0, r: 0 },
            facing: Facing.Northeast,
          },
          {
            id: 'player-1',
            position: { q: targetQ, r: 0 },
            facing: Facing.Southwest,
          },
        ],
      });
      const declared = runAttackPhase(
        session,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: weapons.map((weapon) => weapon.id),
        }),
        new Map([['opponent-1', weapons]]),
        new Map([['opponent-1', 4]]),
        grid,
      );
      return Object.fromEntries(
        extractRangedAttackEvents({
          events: resolveAllAttacks(declared, fixedRoll(2, 3)).events,
          fromIndex: session.events.length,
          attackerId: 'opponent-1',
          targetId: 'player-1',
        }).resolved.map((attack) => [attack.weaponId, attack.toHitNumber]),
      );
    };

    expect(
      volley(4, [makeLargeLaser('ll-1'), makeMediumLaser('ml-1')]),
    ).toEqual({ 'll-1': 4, 'ml-1': 6 });
    expect(volley(2, [makeMediumLaser('ml-1'), makePpc('ppc-1')])).toEqual({
      'ml-1': 4,
      'ppc-1': 6,
    });
  });

  it('adds intervening woods to target woods and caps the number after every modifier', () => {
    const woods = (type: TerrainType) =>
      terrainStringFromFeatures([{ type, level: 1 }]);
    const woodsGrid = makeGrid(6, [
      { coord: { q: 1, r: 0 }, terrain: woods(TerrainType.LightWoods) },
      { coord: { q: 2, r: 0 }, terrain: woods(TerrainType.LightWoods) },
      { coord: { q: 3, r: 0 }, terrain: woods(TerrainType.HeavyWoods) },
    ]);
    const session = buildWeaponAttackSession({
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        {
          id: 'player-1',
          position: { q: 3, r: 0 },
          facing: Facing.Southwest,
        },
      ],
    });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const { declared } = extractRangedAttackEvents({
      events: runAttackPhase(
        session,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
        weaponsByUnit,
        new Map([['opponent-1', 4]]),
        woodsGrid,
      ).events,
      fromIndex: session.events.length,
      attackerId: 'opponent-1',
      targetId: 'player-1',
    });
    const valueOf = (name: string) =>
      declared?.modifiers.find((modifier) => modifier.name === name)?.value;
    expect(valueOf('Intervening Terrain')).toBe(2);
    expect(valueOf('Target Terrain')).toBe(2);

    // 4 gunnery + 4 long range + 5 wounds + 2 heavy woods = 15, capped to 13.
    const cappedSession = buildWeaponAttackSession({
      mapRadius: 10,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
          pilotWounds: 5,
        },
        {
          id: 'player-1',
          position: { q: 7, r: 0 },
          facing: Facing.Southwest,
        },
      ],
    });
    const highTnGrid = makeGrid(10, [
      { coord: { q: 7, r: 0 }, terrain: woods(TerrainType.HeavyWoods) },
    ]);
    expect(
      deriveProjectionForSession(
        cappedSession,
        highTnGrid,
        weaponsByUnit,
        ['ml-1'],
        { q: 7, r: 0 },
      ).toHitNumber,
    ).toBe(13);
  });
});
