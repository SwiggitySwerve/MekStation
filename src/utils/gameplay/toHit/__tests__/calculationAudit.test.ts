/**
 * Focused tests for the read-only opt-in ranged attack calculation audit.
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/rolls/TargetRoll.java:328-338` (integer
 *   additive modifier accumulation into target number)
 * - `megamek/src/megamek/common/RangeType.java:70-115` (per-weapon range
 *   brackets and minimum range penalty)
 * - `megamek/src/megamek/common/actions/compute/ComputeAttackerToHitMods.java:423-451`,
 *   `megamek/src/megamek/common/LosEffects.java:1142-1157`, and
 *   `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:154-155,283-291`
 *   (upstream pilot wound & partial-cover/hull-down rules; MekStation v1
 *   defaults keep BattleMech +1/wound and hull-down +2 replacing +1 partial
 *   cover per `docs/audits/2026-12-12-mekstation-direction.md:312-314` and
 *   `openspec/changes/harden-unit-and-combat-rules/specs/to-hit-resolution/spec.md`).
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

import { calculateToHit } from '../calculate';
import {
  auditRangedAttackCalculation,
  auditRangedAttackEvents,
  extractRangedAttackEvents,
} from '../calculationAudit';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '../stateHydration';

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

function assertStageContract(
  stages: ReturnType<typeof auditRangedAttackCalculation>['stages'],
): void {
  expect(stages.length).toBeGreaterThan(0);
  const seen = new Set<string>();
  for (const stage of stages) {
    expect(stage.id.startsWith('attack.')).toBe(true);
    expect(seen.has(stage.id)).toBe(false);
    seen.add(stage.id);
    expect(stage.policy).toBe('integer');
    expect(['modifier', 'TN']).toContain(stage.unit);
  }
}

describe('ranged attack calculation audit', () => {
  /** @spec openspec/specs/replay-library/spec.md */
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

  // @spec openspec/specs/to-hit-resolution/spec.md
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

  it('traces calculator -> projection -> player/live-AI/compact-AI declaration -> resolution for default covered hull-down + 2 pilot wounds (TN 8) and uncovered hull-down (TN 6)', () => {
    const coverGrid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
    const clearGrid = makeGrid(6);
    const session = buildWeaponAttackSession({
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
          hullDown: true,
        },
      ],
    });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const fromIndex = session.events.length;
    const projection = deriveProjectionForSession(
      session,
      coverGrid,
      weaponsByUnit,
      ['ml-1'],
      { q: 2, r: 0 },
    );
    const directCalc = calculateToHit({
      attacker: buildWeaponAttackAttackerToHitState(
        session.currentState.units['opponent-1'],
        4,
        { id: 'ml-1', name: 'Medium Laser' },
        'player-1',
      ),
      target: buildWeaponAttackTargetToHitState(
        session.currentState.units['player-1'],
        true,
      ),
      rangeBracket: RangeBracket.Short,
      range: 2,
      weaponId: 'ml-1',
    });

    // 1. Live player enriched declaration + resolution.
    const playerResolved = resolveAllAttacks(
      applyInteractiveSessionAttack({
        session,
        weaponsByUnit,
        attackerId: 'opponent-1',
        targetId: 'player-1',
        weaponIds: ['ml-1'],
        grid: coverGrid,
        targetHex: { q: 2, r: 0 },
      }),
      fixedRoll(3, 4),
    );
    const playerAudit = auditRangedAttackEvents({
      events: playerResolved.events,
      fromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      calculation: directCalc,
      weaponCalculations: { 'ml-1': directCalc },
      projection,
    });
    assertStageContract(playerAudit.stages);
    expect(playerAudit.summary.findings).toBe(0);
    expect(playerAudit.summary.firstFinding).toBeNull();
    expect(playerAudit.enrichment).toEqual({
      mode: 'full',
      absentOptionalFields: [],
      perWeapon: { 'ml-1': 'explicit' },
    });
    expect(
      playerAudit.stages.find(
        (s) => s.id === 'attack.projection.cover_modifier',
      ),
    ).toMatchObject({ expected: 0, actual: 0, status: 'exact' });
    expect(
      playerAudit.stages.find(
        (s) => s.id === 'attack.projection.hull_down_modifier',
      ),
    ).toMatchObject({ expected: 2, actual: 2, status: 'exact' });
    expect(
      playerAudit.stages.find(
        (s) => s.id === 'attack.declared.modifier.pilot_wounds',
      ),
    ).toMatchObject({ expected: 2, actual: 2, status: 'exact' });
    expect(
      playerAudit.stages.find(
        (s) => s.id === 'attack.declared.modifier.hull_down',
      ),
    ).toMatchObject({ expected: 2, actual: 2, status: 'exact' });
    expect(
      playerAudit.stages.find((s) => s.id === 'attack.declared.final_tn'),
    ).toMatchObject({ expected: 8, actual: 8, status: 'exact', unit: 'TN' });
    expect(
      playerAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.resolved.to_hit',
      ),
    ).toMatchObject({ expected: 8, actual: 8, status: 'exact', unit: 'TN' });

    // 2. Live interactive AI enriched declaration + resolution.
    const liveAIResolved = resolveAllAttacks(
      runLiveAI(session, {
        unitId: 'opponent-1',
        grid: coverGrid,
        weaponsByUnit,
        botPlayer: new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
      }),
      fixedRoll(4, 4),
    );
    const liveAIAudit = auditRangedAttackEvents({
      events: liveAIResolved.events,
      fromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      calculation: directCalc,
      weaponCalculations: { 'ml-1': directCalc },
      projection,
    });
    assertStageContract(liveAIAudit.stages);
    expect(liveAIAudit.summary.findings).toBe(0);
    expect(liveAIAudit.enrichment?.mode).toBe('full');

    // 3. Raw compact complete-game AI declaration + resolution.
    const compactAIResolved = resolveAllAttacks(
      runAttackPhase(
        session,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
        weaponsByUnit,
        new Map([['opponent-1', 4]]),
        coverGrid,
      ),
      fixedRoll(3, 4),
    );
    const extractedCompact = extractRangedAttackEvents({
      events: compactAIResolved.events,
      fromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
    });
    // Confirm the actual raw event really IS compact (no optional enrichment).
    expect(extractedCompact.declared?.range).toBeUndefined();
    expect(
      extractedCompact.declared?.weaponAttacks?.[0]?.toHitNumber,
    ).toBeUndefined();
    expect(
      extractedCompact.declared?.weaponAttacks?.[0]?.modifiers,
    ).toBeUndefined();

    const compactAIAudit = auditRangedAttackEvents({
      events: compactAIResolved.events,
      fromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      calculation: directCalc,
      weaponCalculations: { 'ml-1': directCalc },
      projection,
    });
    assertStageContract(compactAIAudit.stages);
    expect(compactAIAudit.summary.findings).toBe(0);
    expect(compactAIAudit.enrichment?.mode).toBe('compact');
    expect(compactAIAudit.enrichment?.perWeapon['ml-1']).toBe(
      'compact-inherited',
    );
    expect(compactAIAudit.enrichment?.absentOptionalFields).toEqual(
      expect.arrayContaining([
        'range',
        'weaponAttacks[ml-1].mode',
        'weaponAttacks[ml-1].rangeBracket',
        'weaponAttacks[ml-1].toHitNumber',
        'weaponAttacks[ml-1].modifiers',
      ]),
    );
    expect(
      compactAIAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.declared.final_tn',
      ),
    ).toMatchObject({ expected: 8, actual: 8, status: 'exact' });
    expect(
      compactAIAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.resolved.to_hit',
      ),
    ).toMatchObject({ expected: 8, actual: 8, status: 'exact' });

    // 4. Removing cover makes hull-down +0 -> TN 6 across calculator, projection, compact AI & resolution.
    const uncoveredProjection = deriveProjectionForSession(
      session,
      clearGrid,
      weaponsByUnit,
      ['ml-1'],
      { q: 2, r: 0 },
    );
    const uncoveredCalc = calculateToHit({
      attacker: buildWeaponAttackAttackerToHitState(
        session.currentState.units['opponent-1'],
        4,
        { id: 'ml-1', name: 'Medium Laser' },
        'player-1',
      ),
      target: buildWeaponAttackTargetToHitState(
        session.currentState.units['player-1'],
        false,
      ),
      rangeBracket: RangeBracket.Short,
      range: 2,
      weaponId: 'ml-1',
    });
    const uncoveredCompactResolved = resolveAllAttacks(
      runAttackPhase(
        session,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
        weaponsByUnit,
        new Map([['opponent-1', 4]]),
        clearGrid,
      ),
      fixedRoll(3, 3),
    );
    const uncoveredAudit = auditRangedAttackEvents({
      events: uncoveredCompactResolved.events,
      fromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      calculation: uncoveredCalc,
      weaponCalculations: { 'ml-1': uncoveredCalc },
      projection: uncoveredProjection,
    });
    assertStageContract(uncoveredAudit.stages);
    expect(uncoveredAudit.summary.findings).toBe(0);
    expect(
      uncoveredAudit.stages.find(
        (s) => s.id === 'attack.projection.hull_down_modifier',
      ),
    ).toMatchObject({ expected: 0, actual: 0, status: 'exact' });
    expect(
      uncoveredAudit.stages.find((s) => s.id === 'attack.declared.final_tn'),
    ).toMatchObject({ expected: 6, actual: 6, status: 'exact' });

    // 5. Partial cover WITHOUT hull-down + 2 pilot wounds -> TN 7 (partial_cover +1, hull_down 0).
    const standingSession = buildWeaponAttackSession({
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
          hullDown: false,
        },
      ],
    });
    const standingFromIndex = standingSession.events.length;
    const standingProjection = deriveProjectionForSession(
      standingSession,
      coverGrid,
      weaponsByUnit,
      ['ml-1'],
      { q: 2, r: 0 },
    );
    const standingCalc = calculateToHit({
      attacker: buildWeaponAttackAttackerToHitState(
        standingSession.currentState.units['opponent-1'],
        4,
        { id: 'ml-1', name: 'Medium Laser' },
        'player-1',
      ),
      target: buildWeaponAttackTargetToHitState(
        standingSession.currentState.units['player-1'],
        true,
      ),
      rangeBracket: RangeBracket.Short,
      range: 2,
      weaponId: 'ml-1',
    });
    const standingResolved = resolveAllAttacks(
      runAttackPhase(
        standingSession,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
        weaponsByUnit,
        new Map([['opponent-1', 4]]),
        coverGrid,
      ),
      fixedRoll(3, 4),
    );
    const standingAudit = auditRangedAttackEvents({
      events: standingResolved.events,
      fromIndex: standingFromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      calculation: standingCalc,
      weaponCalculations: { 'ml-1': standingCalc },
      projection: standingProjection,
    });
    assertStageContract(standingAudit.stages);
    expect(standingAudit.summary.findings).toBe(0);
    expect(standingAudit.enrichment?.mode).toBe('compact');
    expect(
      standingAudit.stages.find(
        (s) => s.id === 'attack.projection.cover_modifier',
      ),
    ).toMatchObject({ expected: 1, actual: 1, status: 'exact' });
    expect(
      standingAudit.stages.find(
        (s) => s.id === 'attack.projection.hull_down_modifier',
      ),
    ).toMatchObject({ expected: 0, actual: 0, status: 'exact' });
    expect(
      standingAudit.stages.find((s) => s.id === 'attack.declared.final_tn'),
    ).toMatchObject({ expected: 7, actual: 7, status: 'exact' });

    // 6. Standalone audit of raw compact AI events without projection or calculator.
    const standaloneCompactAudit = auditRangedAttackEvents({
      events: compactAIResolved.events,
      fromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
    });
    assertStageContract(standaloneCompactAudit.stages);
    expect(standaloneCompactAudit.summary.findings).toBe(0);
    expect(standaloneCompactAudit.enrichment?.mode).toBe('compact');
    expect(
      standaloneCompactAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.resolved.to_hit',
      ),
    ).toMatchObject({ expected: 8, actual: 8, status: 'exact' });
  });

  it('traces per-weapon mixed-range and mixed-minimum-range volleys and catches dropped per-weapon overrides', () => {
    const grid = makeGrid(8);
    const mixedRangeSession = buildWeaponAttackSession({
      mapRadius: 8,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        {
          id: 'player-1',
          position: { q: 4, r: 0 },
          facing: Facing.Southwest,
        },
      ],
    });
    const mixedRangeWeapons = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeLargeLaser('ll-1'), makeMediumLaser('ml-1')]],
    ]);
    const mixedFromIndex = mixedRangeSession.events.length;
    const mixedProjection = deriveProjectionForSession(
      mixedRangeSession,
      grid,
      mixedRangeWeapons,
      ['ll-1', 'ml-1'],
      { q: 4, r: 0 },
    );

    const mixedCompleteResolved = resolveAllAttacks(
      runAttackPhase(
        mixedRangeSession,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ll-1', 'ml-1'],
        }),
        mixedRangeWeapons,
        new Map([['opponent-1', 4]]),
        grid,
      ),
      fixedRoll(2, 3),
    );
    const mixedAudit = auditRangedAttackEvents({
      events: mixedCompleteResolved.events,
      fromIndex: mixedFromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      projection: mixedProjection,
    });
    assertStageContract(mixedAudit.stages);
    expect(mixedAudit.summary.findings).toBe(0);
    expect(mixedAudit.enrichment?.mode).toBe('full');
    expect(mixedAudit.weapons.map((w) => w.weaponId)).toEqual(['ll-1', 'ml-1']);
    expect(
      mixedAudit.stages.find(
        (s) => s.id === 'attack.weapon.ll-1.resolved.to_hit',
      ),
    ).toMatchObject({ expected: 4, actual: 4, status: 'exact' });
    expect(
      mixedAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.resolved.to_hit',
      ),
    ).toMatchObject({ expected: 6, actual: 6, status: 'exact' });

    // The raw declaration must retain the Medium-range override too.
    const raw = declareAttack(
      mixedRangeSession,
      'opponent-1',
      'player-1',
      buildWeaponAttacks(
        ['ll-1', 'ml-1'],
        mixedRangeWeapons.get('opponent-1') ?? [],
        'opponent-1',
      ),
      4,
      RangeBracket.Short,
    );
    const rawAudit = auditRangedAttackEvents({
      events: resolveAllAttacks(raw, fixedRoll(2, 3)).events,
      fromIndex: mixedFromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      projection: mixedProjection,
    });
    expect(rawAudit.summary.findings).toBe(0);

    // Simulate an old compact producer dropping the per-mount terms.
    const rawUnenrichedSession = resolveAllAttacks(
      hydrateGameSessionFromEvents(
        raw.id,
        raw.events.map((event, index) => {
          if (
            index < mixedFromIndex ||
            event.type !== GameEventType.AttackDeclared
          )
            return event;
          const payload = event.payload as IAttackDeclaredPayload;
          const weaponAttacks = payload.weaponAttacks?.map(
            ({ toHitNumber: _tn, modifiers: _modifiers, ...base }) => base,
          );
          return { ...event, payload: { ...payload, weaponAttacks } };
        }),
      ),
      fixedRoll(2, 3),
    );
    const brokenCompactAudit = auditRangedAttackEvents({
      events: rawUnenrichedSession.events,
      fromIndex: mixedFromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      projection: mixedProjection,
    });
    assertStageContract(brokenCompactAudit.stages);
    expect(brokenCompactAudit.enrichment?.mode).toBe('compact');
    expect(brokenCompactAudit.summary.findings).toBeGreaterThanOrEqual(2);
    expect(brokenCompactAudit.summary.firstFinding).toBe(
      'attack.weapon.ml-1.declared.modifier.range',
    );
    expect(
      brokenCompactAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.declared.modifier.range',
      ),
    ).toMatchObject({
      expected: 2,
      actual: 0,
      status: 'different',
      decisionDelta: -2,
    });
    expect(
      brokenCompactAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.declared.final_tn',
      ),
    ).toMatchObject({
      expected: 6,
      actual: 4,
      status: 'different',
      decisionDelta: -2,
    });

    // Mixed minimum-range volley: ML (TN 4) + PPC (min-range 3 at distance 2 -> TN 6).
    const minRangeSession = buildWeaponAttackSession({
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        {
          id: 'player-1',
          position: { q: 2, r: 0 },
          facing: Facing.Southwest,
        },
      ],
    });
    const minRangeWeapons = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1'), makePpc('ppc-1')]],
    ]);
    const minFromIndex = minRangeSession.events.length;
    const minProjection = deriveProjectionForSession(
      minRangeSession,
      grid,
      minRangeWeapons,
      ['ml-1', 'ppc-1'],
      { q: 2, r: 0 },
    );
    const minResolved = resolveAllAttacks(
      runAttackPhase(
        minRangeSession,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1', 'ppc-1'],
        }),
        minRangeWeapons,
        new Map([['opponent-1', 4]]),
        grid,
      ),
      fixedRoll(2, 3),
    );
    const minAudit = auditRangedAttackEvents({
      events: minResolved.events,
      fromIndex: minFromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      projection: minProjection,
    });
    assertStageContract(minAudit.stages);
    expect(minAudit.summary.findings).toBe(0);
    expect(
      minAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.declared.final_tn',
      ),
    ).toMatchObject({ expected: 4, actual: 4, status: 'exact' });
    expect(
      minAudit.stages.find(
        (s) => s.id === 'attack.weapon.ppc-1.declared.modifier.minimum_range',
      ),
    ).toMatchObject({ expected: 2, actual: 2, status: 'exact' });
    expect(
      minAudit.stages.find(
        (s) => s.id === 'attack.weapon.ppc-1.resolved.to_hit',
      ),
    ).toMatchObject({ expected: 6, actual: 6, status: 'exact' });
  });

  it('detects two cancelling modifiers when final TN matches instead of trusting totals', () => {
    const coverGrid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
    const session = buildWeaponAttackSession({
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
          hullDown: true,
        },
      ],
    });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const projection = deriveProjectionForSession(
      session,
      coverGrid,
      weaponsByUnit,
      ['ml-1'],
      { q: 2, r: 0 },
    );

    // Real projection: Gunnery 4 + Hull-Down 2 + Pilot Wounds 2 = TN 8 (no Partial Cover).
    // Tampered declaration: Gunnery 4 + Partial Cover 1 + Hull-Down 2 + Pilot Wounds 1 = TN 8!
    // Total TN matches (8 === 8), and sum_to_final_tn matches (8 === 8),
    // yet two modifiers cancelled (+1 Partial Cover vs -1 Pilot Wounds).
    const cancellingModifiers = [
      { name: 'Gunnery Skill', value: 4, source: 'base' },
      { name: 'Range (short)', value: 0, source: 'range' },
      { name: 'Attacker Movement', value: 0, source: 'attacker_movement' },
      { name: 'Target Movement (TMM)', value: 0, source: 'target_movement' },
      { name: 'Heat', value: 0, source: 'heat' },
      { name: 'Partial Cover', value: 1, source: 'terrain' },
      { name: 'Hull-Down', value: 2, source: 'terrain' },
      { name: 'Pilot Wounds', value: 1, source: 'other' },
    ] as const;
    const tamperedDeclared: IAttackDeclaredPayload = {
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weapons: ['ml-1'],
      range: RangeBracket.Short,
      toHitNumber: 8,
      modifiers: cancellingModifiers,
      weaponAttacks: [
        {
          weaponId: 'ml-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
          mode: 'Direct',
          toHitNumber: 8,
          modifiers: cancellingModifiers,
        },
      ],
    };
    const resolved: IAttackResolvedPayload = {
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weaponId: 'ml-1',
      roll: 8,
      toHitNumber: 8,
      hit: true,
    };

    const audit = auditRangedAttackCalculation({
      projection,
      declared: tamperedDeclared,
      resolved: [resolved],
    });
    assertStageContract(audit.stages);
    expect(
      audit.stages.find((s) => s.id === 'attack.declared.final_tn'),
    ).toMatchObject({ expected: 8, actual: 8, status: 'exact' });
    expect(
      audit.stages.find((s) => s.id === 'attack.declared.sum_to_final_tn'),
    ).toMatchObject({ expected: 8, actual: 8, status: 'exact' });
    expect(
      audit.stages.find((s) => s.id === 'attack.weapon.ml-1.resolved.to_hit'),
    ).toMatchObject({ expected: 8, actual: 8, status: 'exact' });

    expect(audit.summary.findings).toBe(4);
    expect(audit.summary.counts.different).toBe(4);
    expect(audit.summary.firstFinding).toBe(
      'attack.declared.modifier.pilot_wounds',
    );
    expect(
      audit.stages.find(
        (s) => s.id === 'attack.declared.modifier.pilot_wounds',
      ),
    ).toMatchObject({
      expected: 2,
      actual: 1,
      status: 'different',
      decisionDelta: -1,
    });
    expect(
      audit.stages.find(
        (s) => s.id === 'attack.declared.modifier.partial_cover',
      ),
    ).toMatchObject({
      expected: 0,
      actual: 1,
      status: 'different',
      decisionDelta: 1,
    });
    expect(
      audit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.declared.modifier.pilot_wounds',
      ),
    ).toMatchObject({
      expected: 2,
      actual: 1,
      status: 'different',
      decisionDelta: -1,
    });
    expect(
      audit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.declared.modifier.partial_cover',
      ),
    ).toMatchObject({
      expected: 0,
      actual: 1,
      status: 'different',
      decisionDelta: 1,
    });
  });

  it('distinguishes absent optional enrichment from real missing, different, and invalid facts', () => {
    const coverGrid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
    const session = buildWeaponAttackSession({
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
          hullDown: true,
        },
      ],
    });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const projection = deriveProjectionForSession(
      session,
      coverGrid,
      weaponsByUnit,
      ['ml-1'],
      { q: 2, r: 0 },
    );

    // 1. Missing weaponAttacks entry is a real missing fact (NOT absent optional enrichment).
    const missingWeaponEntry: IAttackDeclaredPayload = {
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weapons: ['ml-1'],
      toHitNumber: 8,
      modifiers: projection.toHitModifiers ?? [],
      weaponAttacks: [],
    };
    const missingEntryAudit = auditRangedAttackCalculation({
      projection,
      declared: missingWeaponEntry,
    });
    assertStageContract(missingEntryAudit.stages);
    expect(missingEntryAudit.enrichment?.perWeapon['ml-1']).toBe(
      'missing-weapon-entry',
    );
    expect(
      missingEntryAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.declared.final_tn',
      ),
    ).toMatchObject({ status: 'missing', actual: null });
    expect(missingEntryAudit.summary.counts.missing).toBeGreaterThanOrEqual(2);

    // 2. Explicit per-weapon TN without per-weapon modifiers must NOT silently inherit volley modifiers.
    const missingWeaponMods: IAttackDeclaredPayload = {
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weapons: ['ml-1'],
      toHitNumber: 8,
      modifiers: projection.toHitModifiers ?? [],
      weaponAttacks: [
        {
          weaponId: 'ml-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
          toHitNumber: 8,
        },
      ],
    };
    const missingModsAudit = auditRangedAttackCalculation({
      projection,
      declared: missingWeaponMods,
    });
    assertStageContract(missingModsAudit.stages);
    expect(missingModsAudit.enrichment?.perWeapon['ml-1']).toBe(
      'partial-missing-modifiers',
    );
    expect(
      missingModsAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.declared.base',
      ),
    ).toMatchObject({ status: 'missing', actual: null });

    // 3. Missing resolution event + mismatched resolved TN.
    const compactDeclared: IAttackDeclaredPayload = {
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weapons: ['ml-1'],
      toHitNumber: 8,
      modifiers: projection.toHitModifiers ?? [],
      weaponAttacks: [
        {
          weaponId: 'ml-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
        },
      ],
    };
    const missingResolvedAudit = auditRangedAttackCalculation({
      projection,
      declared: compactDeclared,
      resolved: [],
    });
    expect(
      missingResolvedAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.resolved.to_hit',
      ),
    ).toMatchObject({ status: 'missing', expected: 8, actual: null });

    const wrongResolvedAudit = auditRangedAttackCalculation({
      projection,
      declared: compactDeclared,
      resolved: [
        {
          attackerId: 'opponent-1',
          targetId: 'player-1',
          weaponId: 'ml-1',
          roll: 7,
          toHitNumber: 6,
          hit: true,
        },
      ],
    });
    expect(
      wrongResolvedAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.resolved.to_hit',
      ),
    ).toMatchObject({
      status: 'different',
      expected: 8,
      actual: 6,
      decisionDelta: -2,
    });

    // 4. Fractional/invalid modifiers that sum to an integer (0.5 + 0.5) must still flag 'invalid'.
    const invalidDeclared: IAttackDeclaredPayload = {
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weapons: ['ml-1'],
      toHitNumber: 8,
      modifiers: [
        { name: 'Gunnery Skill', value: 4, source: 'base' },
        { name: 'Hull-Down', value: 2, source: 'terrain' },
        { name: 'Pilot Wounds', value: 1.5, source: 'other' },
        { name: 'Pilot Wounds', value: 0.5, source: 'other' },
      ],
      weaponAttacks: [
        {
          weaponId: 'ml-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
        },
      ],
    };
    const invalidAudit = auditRangedAttackCalculation({
      projection,
      declared: invalidDeclared,
    });
    expect(
      invalidAudit.stages.find(
        (s) => s.id === 'attack.declared.modifier.pilot_wounds',
      ),
    ).toMatchObject({ status: 'invalid' });
    expect(invalidAudit.summary.counts.invalid).toBeGreaterThanOrEqual(1);

    // 5. Projection cover_modifier mismatch (stale +1 cover while Hull-Down replaced it in modifiers).
    const staleCoverProjection: ICombatRangeHex = {
      ...projection,
      targetCoverModifier: 1,
    };
    const staleCoverAudit = auditRangedAttackCalculation({
      projection: staleCoverProjection,
    });
    expect(
      staleCoverAudit.stages.find(
        (s) => s.id === 'attack.projection.cover_modifier',
      ),
    ).toMatchObject({
      expected: 0,
      actual: 1,
      status: 'different',
      decisionDelta: 1,
    });

    // 6. Read-only guarantee: raw events array and payloads are untouched.
    const rawEventsSnapshot = JSON.stringify(session.events);
    const missingEventAudit = auditRangedAttackEvents({
      events: session.events as readonly IGameEvent[],
      fromIndex: session.events.length,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      projection,
    });
    expect(
      missingEventAudit.stages.find((s) => s.id === 'attack.declared.final_tn'),
    ).toMatchObject({ status: 'missing', actual: null });
    expect(JSON.stringify(session.events)).toBe(rawEventsSnapshot);

    // 7. Explicit per-weapon modifiers without per-weapon toHitNumber catches mismatch with inherited volley TN.
    const partialMissingToHit: IAttackDeclaredPayload = {
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weapons: ['ml-1'],
      toHitNumber: 4,
      modifiers: [
        { name: 'Gunnery Skill', value: 4, source: 'base' },
        { name: 'Range (short)', value: 0, source: 'range' },
      ],
      weaponAttacks: [
        {
          weaponId: 'ml-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
          modifiers: [
            { name: 'Gunnery Skill', value: 4, source: 'base' },
            { name: 'Range (medium)', value: 2, source: 'range' },
          ],
        },
      ],
    };
    const partialToHitAudit = auditRangedAttackCalculation({
      declared: partialMissingToHit,
    });
    expect(partialToHitAudit.enrichment?.perWeapon['ml-1']).toBe(
      'partial-missing-to-hit',
    );
    expect(
      partialToHitAudit.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.declared.sum_to_final_tn',
      ),
    ).toMatchObject({
      expected: 6,
      actual: 4,
      status: 'different',
      decisionDelta: -2,
    });

    // 8. Missing base gunnery modifier in AttackDeclared is a real missing finding.
    const missingBaseAudit = auditRangedAttackCalculation({
      declared: {
        attackerId: 'opponent-1',
        targetId: 'player-1',
        weapons: ['ml-1'],
        toHitNumber: 4,
        modifiers: [{ name: 'Range (short)', value: 0, source: 'range' }],
        weaponAttacks: [
          {
            weaponId: 'ml-1',
            weaponName: 'Medium Laser',
            damage: 5,
            heat: 3,
          },
        ],
      },
    });
    expect(
      missingBaseAudit.stages.find((s) => s.id === 'attack.declared.base'),
    ).toMatchObject({ status: 'missing', actual: null });
    expect(
      missingBaseAudit.stages.find(
        (s) => s.id === 'attack.declared.sum_to_final_tn',
      ),
    ).toMatchObject({ status: 'missing' });

    // 9. requireResolution flags missing AttackResolved when declaration has not resolved yet.
    const declaredOnly = runAttackPhase(
      session,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ml-1'],
      }),
      weaponsByUnit,
      new Map([['opponent-1', 4]]),
      coverGrid,
    );
    const unresolvedAllowed = auditRangedAttackEvents({
      events: declaredOnly.events,
      fromIndex: session.events.length,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      projection,
    });
    expect(unresolvedAllowed.summary.findings).toBe(0);
    expect(
      unresolvedAllowed.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.resolved.to_hit',
      ),
    ).toBeUndefined();

    const unresolvedRequired = auditRangedAttackEvents({
      events: declaredOnly.events,
      fromIndex: session.events.length,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      projection,
      requireResolution: true,
    });
    expect(
      unresolvedRequired.stages.find(
        (s) => s.id === 'attack.weapon.ml-1.resolved.to_hit',
      ),
    ).toMatchObject({ status: 'missing', expected: 8, actual: null });

    // 10. Rejects empty traces and mismatched event types.
    expect(() => auditRangedAttackCalculation({})).toThrow(/empty/i);
    expect(() =>
      auditRangedAttackCalculation({
        declared: session.events[0],
      }),
    ).toThrow(/Expected AttackDeclared event/);
  });

  it('reconciles intervening woods and applies the impossible-shot cap after all terrain modifiers', () => {
    const woodsGrid = makeGrid(6, [
      {
        coord: { q: 1, r: 0 },
        terrain: terrainStringFromFeatures([
          { type: TerrainType.LightWoods, level: 1 },
        ]),
      },
      {
        coord: { q: 2, r: 0 },
        terrain: terrainStringFromFeatures([
          { type: TerrainType.LightWoods, level: 1 },
        ]),
      },
      {
        coord: { q: 3, r: 0 },
        terrain: terrainStringFromFeatures([
          { type: TerrainType.HeavyWoods, level: 1 },
        ]),
      },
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
    const fromIndex = session.events.length;
    const projection = deriveProjectionForSession(
      session,
      woodsGrid,
      weaponsByUnit,
      ['ml-1'],
      { q: 3, r: 0 },
    );

    // Enriched complete-game AI declaration reconciles 2x intervening light woods (+2) + heavy woods target (+2) -> TN 8.
    const enrichedResolved = resolveAllAttacks(
      runAttackPhase(
        session,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
        weaponsByUnit,
        new Map([['opponent-1', 4]]),
        woodsGrid,
      ),
      fixedRoll(4, 4),
    );
    const enrichedAudit = auditRangedAttackEvents({
      events: enrichedResolved.events,
      fromIndex,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      projection,
    });
    assertStageContract(enrichedAudit.stages);
    expect(enrichedAudit.summary.findings).toBe(0);
    expect(
      enrichedAudit.stages.find(
        (s) => s.id === 'attack.declared.modifier.intervening_terrain',
      ),
    ).toMatchObject({ expected: 2, actual: 2, status: 'exact' });
    expect(
      enrichedAudit.stages.find(
        (s) => s.id === 'attack.declared.modifier.target_terrain',
      ),
    ).toMatchObject({ expected: 2, actual: 2, status: 'exact' });

    // Collect the complete additive total before applying MekStation's cap.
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
      {
        coord: { q: 7, r: 0 },
        terrain: terrainStringFromFeatures([
          { type: TerrainType.HeavyWoods, level: 1 },
        ]),
      },
    ]);
    const highTnProjection = deriveProjectionForSession(
      cappedSession,
      highTnGrid,
      weaponsByUnit,
      ['ml-1'],
      { q: 7, r: 0 },
    );
    const rawHighTnDeclared = declareAttack(
      cappedSession,
      'opponent-1',
      'player-1',
      buildWeaponAttacks(
        ['ml-1'],
        weaponsByUnit.get('opponent-1') ?? [],
        'opponent-1',
      ),
      7,
      RangeBracket.Long,
      undefined,
      { q: 7, r: 0 },
      false,
      [],
      {
        name: 'Target Terrain',
        value: 2,
        source: 'terrain',
        description: 'Target in heavy woods: +2',
      },
    );
    const highTnAudit = auditRangedAttackEvents({
      events: rawHighTnDeclared.events,
      fromIndex: cappedSession.events.length,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      projection: highTnProjection,
    });
    assertStageContract(highTnAudit.stages);
    // Modifiers sum to 4 (gunnery) + 4 (long) + 5 (wounds) + 2 (heavy woods) = 15.
    expect(highTnProjection.toHitNumber).toBe(13);
    expect(
      highTnAudit.stages.find(
        (s) => s.id === 'attack.projection.sum_to_final_tn',
      ),
    ).toMatchObject({
      expected: 13,
      actual: 13,
      status: 'exact',
      inputs: { base: 4, modifierSum: 11, uncapped: 15 },
    });
    expect(
      highTnAudit.stages.find((s) => s.id === 'attack.declared.final_tn'),
    ).toMatchObject({
      expected: 13,
      actual: 13,
      status: 'exact',
      decisionDelta: 0,
    });
    expect(highTnAudit.summary.findings).toBe(0);

    // A bad term can be masked by the cap. Keep checking contributions independently.
    const declared = extractRangedAttackEvents({
      events: rawHighTnDeclared.events,
      fromIndex: cappedSession.events.length,
    }).declared!;
    const changed = auditRangedAttackCalculation({
      projection: highTnProjection,
      declared: {
        ...declared,
        modifiers: declared.modifiers.map((mod) =>
          mod.name === 'Target Terrain' ? { ...mod, value: 1 } : mod,
        ),
      },
    });
    expect(
      changed.stages.find(
        (stage) => stage.id === 'attack.declared.modifier.target_terrain',
      ),
    ).toMatchObject({
      expected: 2,
      actual: 1,
      status: 'different',
    });
    const invalid = auditRangedAttackCalculation({
      declared: {
        ...declared,
        modifiers: [
          ...declared.modifiers,
          { name: 'Invalid', source: 'other', value: 14.5 },
        ],
      },
    });
    expect(
      invalid.stages.find(
        (stage) => stage.id === 'attack.declared.sum_to_final_tn',
      ),
    ).toMatchObject({ status: 'invalid' });
  });
});
