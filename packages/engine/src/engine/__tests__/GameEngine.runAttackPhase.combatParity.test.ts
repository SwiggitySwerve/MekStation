/**
 * Phase 2 shared-rules parity & compact-enrichment compatibility tests for
 * complete-game AI (`GameEngine.phases.ts:runAttackPhase`).
 *
 * Verifies:
 * 1. `runAttackPhase` uses the same authoritative attack projection/hydration
 *    (`declareInteractiveSessionAttackGroup`) as live player & interactive AI
 *    (partial cover + hull-down, pilot wounds, vehicle cover eligibility, real
 *    hex distance/range brackets, intervening + target terrain, C3 network,
 *    indirect fire + AMS mounts, mixed-weapon per-weapon TNs, multi-target
 *    `weaponTargets`, and blocked-LOS / hull-down legality).
 * 2. Complete-game AI preserves the existing compact `AttackDeclared` payload
 *    ONLY when projection enrichment is provably redundant and semantically
 *    safe (Short range, Direct mode, no C3, no indirect fire, volley TN &
 *    modifiers identical to `declareAttack`, and every weapon uniform Direct +
 *    Short + matching volley TN & modifiers).
 * 3. Whenever non-Short range, differing per-weapon ranges/TNs/modifiers, C3,
 *    indirect fire, non-Direct mode, or projection-only modifiers require
 *    detail, `runAttackPhase` retains full enrichment matching live player/AI.
 * 4. Human single-target, human volley, and live interactive AI declarations
 *    NEVER drop enrichment fields.
 *
 * Pinned reference: MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - Range brackets & C3: `RangeType.java:70-165`, `Compute.java:1558-1635`.
 * - Indirect fire: `ComputeToHit.java:359-406,1660-1706`.
 * - Partial cover & hull-down (local MekStation v1 defaults diverge):
 *   `LosEffects.java:1142-1157`, `ComputeTerrainMods.java:155,284-308`,
 *   `ComputeAttackerToHitMods.java:423-451`; local decisions documented in
 *   `docs/CAMPAIGN-HOUSE-RULES.md:15-26`.
 */

import { describe, expect, it, jest } from '@jest/globals';

import type {
  IAttackEvent,
  IRetreatEvent,
} from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import { planTurn } from '@/simulation/ai/AILancePlanner';
import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SideKeyedAIPlayer } from '@/simulation/ai/SideKeyedAIPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { toAIUnitState as toRunnerAIUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  FiringArc,
  GameEventType,
  GameSide,
  MovementType,
  RangeBracket,
  TerrainType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  addC3Network,
  createC3MasterSlaveNetwork,
  createC3Unit,
  createEmptyC3State,
} from '@/utils/gameplay/c3Network';
import { createPilotHitEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  lockMovement,
  resolveAllAttacks,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { runAttackPhase } from '../GameEngine.phases';
import {
  applyInteractiveSessionAttack,
  applyInteractiveSessionVolley,
} from '../InteractiveSession.actions';
import {
  runInteractiveSessionAITurn,
  type IInteractiveSessionAIContext,
} from '../InteractiveSession.ai';

type EnrichedWeaponAttack = NonNullable<
  IAttackDeclaredPayload['weaponAttacks']
>[number] & {
  readonly rangeBracket?: RangeBracket;
};

function makeMediumLaser(
  id: string,
  overrides: Partial<IWeapon> = {},
): IWeapon {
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
    ...overrides,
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

function makeLrm15(id: string): IWeapon {
  return {
    id,
    name: 'LRM-15',
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    damage: 9,
    heat: 5,
    minRange: 6,
    ammoPerTon: 8,
    destroyed: false,
  };
}

function makeAmsWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Anti-Missile System',
    shortRange: 1,
    mediumRange: 1,
    longRange: 1,
    damage: 0,
    heat: 1,
    minRange: 0,
    ammoPerTon: 12,
    destroyed: false,
    location: 'center_torso',
    mountingArc: FiringArc.Front,
  };
}

function makeGrid(
  radius: number,
  edits: ReadonlyArray<{
    readonly coord: IHexCoordinate;
    readonly terrain?: string;
    readonly elevation?: number;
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
      ...(edit.terrain !== undefined ? { terrain: edit.terrain } : {}),
      ...(edit.elevation !== undefined ? { elevation: edit.elevation } : {}),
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

function buildWeaponAttackSession(options: {
  readonly units: readonly IGameUnit[];
  readonly placements: readonly IUnitPlacement[];
  readonly mapRadius?: number;
  readonly c3Network?: ReturnType<typeof addC3Network>;
}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: options.mapRadius ?? 10,
      turnLimit: 30,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    options.units,
    options.c3Network ? { c3Network: options.c3Network } : undefined,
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
    super(new SeededRandom(17));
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
    readonly side: GameSide;
    readonly unitId: string;
    readonly grid: IHexGrid;
    readonly botPlayer: BotPlayer;
    readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  },
): IGameSession {
  let session = initialSession;
  const context: IInteractiveSessionAIContext = {
    side: options.side,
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

function attackDeclaredPayloads(
  session: IGameSession,
  fromIndex: number,
): readonly IAttackDeclaredPayload[] {
  return session.events
    .slice(fromIndex)
    .filter((event) => event.type === GameEventType.AttackDeclared)
    .map((event) => event.payload as IAttackDeclaredPayload);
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

describe('Complete-game AI runAttackPhase parity & compact payload compatibility (R1)', () => {
  const baseUnits: readonly IGameUnit[] = [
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

  const vehicleArmor: Record<string, number> = {
    [VehicleLocation.FRONT]: 20,
    [VehicleLocation.LEFT]: 15,
    [VehicleLocation.RIGHT]: 15,
    [VehicleLocation.REAR]: 10,
  };
  const vehicleStructure: Record<string, number> = {
    [VehicleLocation.FRONT]: 10,
    [VehicleLocation.LEFT]: 10,
    [VehicleLocation.RIGHT]: 10,
    [VehicleLocation.REAR]: 10,
  };

  describe.each(['interactive', 'complete', 'runner'] as const)(
    '%s autonomous line of sight',
    (mode) => {
      it.each([
        { spotter: false, hullDownVehicle: false },
        { spotter: true, hullDownVehicle: false },
        { spotter: true, hullDownVehicle: true },
      ])(
        'uses the available spotting network (spotter $spotter, hull-down vehicle $hullDownVehicle)',
        ({ spotter, hullDownVehicle }) => {
          const grid = makeGrid(9, [{ coord: { q: 2, r: 0 }, elevation: 3 }]);
          const shooter: IGameUnit = {
            ...baseUnits[0],
            ...(hullDownVehicle
              ? {
                  unitType: UnitType.VEHICLE,
                  vehicleInit: {
                    motionType: GroundMotionType.TRACKED,
                    originalCruiseMP: 4,
                    armor: vehicleArmor,
                    structure: vehicleStructure,
                  },
                }
              : {}),
            ammoConstruction: [
              {
                binId: 'bin-1',
                weaponType: 'LRM-15',
                location: 'right_torso',
                maxRounds: 8,
                damagePerRound: 15,
                isExplosive: true,
              },
            ],
          };
          const open = { ...baseUnits[1], id: 'player-open' };
          const observer = { ...baseUnits[0], id: 'opponent-spotter' };
          const session = buildWeaponAttackSession({
            units: [
              shooter,
              baseUnits[1],
              open,
              ...(spotter ? [observer] : []),
            ],
            mapRadius: 9,
            placements: [
              {
                id: shooter.id,
                position: { q: 0, r: 0 },
                facing: Facing.Southeast,
                hullDown: hullDownVehicle,
              },
              { id: baseUnits[1].id, position: { q: spotter ? 5 : 7, r: 0 } },
              { id: open.id, position: { q: 0, r: 5 } },
              ...(spotter
                ? [{ id: observer.id, position: { q: 5, r: 1 } }]
                : []),
            ],
          });
          const weaponsByUnit = new Map<string, readonly IWeapon[]>([
            [
              shooter.id,
              [
                makeMediumLaser('laser'),
                {
                  ...makeLrm15('lrm-15-1'),
                  ...(hullDownVehicle
                    ? { vehicleMountLocation: VehicleLocation.FRONT }
                    : {}),
                },
              ],
            ],
            [baseUnits[1].id, [{ ...makePpc('ppc'), damage: 60 }]],
            [open.id, [makeMediumLaser('small-threat')]],
          ]);
          const bot = new BotPlayer(new SeededRandom(9));
          const calls = jest.spyOn(bot, 'playAttackPhase');
          const before = session.events.length;
          const events = [...session.events];
          if (mode === 'runner') {
            runWeaponAttackForUnit({
              currentState: session.currentState,
              unitId: shooter.id,
              botPlayer: bot,
              allAIUnits: Object.values(session.currentState.units).map((u) =>
                toRunnerAIUnitState(u, weaponsByUnit.get(u.id)),
              ),
              events,
              gameId: session.id,
              d6Roller: () => 2,
              grid,
              weaponsByUnit,
              getOrSeedManifest: createWeaponAttackManifestResolver(undefined),
            });
          } else {
            const result =
              mode === 'complete'
                ? runAttackPhase(session, bot, weaponsByUnit, new Map(), grid)
                : runLiveAI(session, {
                    side: GameSide.Opponent,
                    unitId: shooter.id,
                    grid,
                    weaponsByUnit,
                    botPlayer: bot,
                  });
            events.push(...result.events.slice(before));
          }
          const decision =
            calls.mock.results[
              calls.mock.calls.findIndex(([u]) => u.unitId === shooter.id)
            ];
          expect(decision?.value).toMatchObject({
            payload: {
              targetId: spotter ? baseUnits[1].id : open.id,
              weapons: spotter ? ['lrm-15-1'] : ['laser'],
            },
          });
          if (spotter) {
            expect(decision?.value).toHaveProperty(
              'payload.indirectWeaponIds',
              ['lrm-15-1'],
            );
          } else {
            expect(decision?.value).not.toHaveProperty(
              'payload.indirectWeaponIds',
            );
          }
          const [projected, targets] = calls.mock.calls.find(
            ([u]) => u.unitId === shooter.id,
          )!;
          const target = targets.find(
            (u) => u.unitId === (spotter ? baseUnits[1].id : open.id),
          )!;
          const estimate = estimateAIAttackToHit(projected, target, {
            grid,
            enforceWeaponPlanningLegality: true,
          });
          expect(estimate.usesIndirectFire).toBe(spotter);
          const ownEvents = events
            .slice(before)
            .filter((e) => e.actorId === shooter.id);
          expect(
            ownEvents.filter((e) => e.type === GameEventType.AttackInvalid),
          ).toHaveLength(0);
          expect(
            ownEvents
              .filter((e) => e.type === GameEventType.AttackDeclared)
              .map((e) => (e.payload as IAttackDeclaredPayload).targetId),
          ).toEqual([spotter ? baseUnits[1].id : open.id]);
          const declared = ownEvents.find(
            (e) => e.type === GameEventType.AttackDeclared,
          )!.payload as IAttackDeclaredPayload;
          expect(estimate.finalToHit).toBe(declared.toHitNumber);
        },
      );
    },
  );

  it.each(['interactive', 'complete'] as const)(
    'forwards the actual grid to the %s attack planner',
    (mode) => {
      const grid = makeGrid(6);
      const session = buildWeaponAttackSession({
        units: baseUnits,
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
      const weaponsByUnit = new Map<string, readonly IWeapon[]>([
        ['opponent-1', [makeMediumLaser('ml-1')]],
      ]);
      const bot: BotPlayer = new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ml-1'],
      });
      const calls = jest.spyOn(bot, 'playAttackPhase');
      if (mode === 'interactive') {
        runLiveAI(session, {
          side: GameSide.Opponent,
          unitId: 'opponent-1',
          grid,
          weaponsByUnit,
          botPlayer: bot,
        });
      } else {
        runAttackPhase(session, bot, weaponsByUnit, new Map(), grid);
      }
      const call = calls.mock.calls.find(
        ([unit]) => unit.unitId === 'opponent-1',
      );
      expect(call?.[3]).toBe(grid);
      expect(call?.[2]).toBeUndefined();
    },
  );

  it('dispatches both optional contexts by side without changing the old two-argument call', () => {
    const left = new BotPlayer(new SeededRandom(17));
    const right = new BotPlayer(new SeededRandom(18));
    const leftSpy = jest.spyOn(left, 'playAttackPhase').mockReturnValue(null);
    const rightSpy = jest.spyOn(right, 'playAttackPhase').mockReturnValue(null);
    const bot = new SideKeyedAIPlayer(left, right);
    const attacker: IAIUnitState = {
      unitId: 'opponent-1',
      position: { q: 0, r: 0 },
      facing: Facing.North,
      heat: 0,
      weapons: [],
      ammo: {},
      destroyed: false,
      gunnery: 4,
      movementType: MovementType.Stationary,
      hexesMoved: 0,
      prone: false,
    };
    const grid = makeGrid(3);
    const context = { plan: planTurn([attacker], []), lancemates: [] };
    bot.playAttackPhase(attacker, [], context, grid);
    expect(rightSpy).toHaveBeenCalledWith(attacker, [], context, grid);
    expect(leftSpy).not.toHaveBeenCalled();
    bot.playAttackPhase(attacker, []);
    expect(rightSpy).toHaveBeenLastCalledWith(attacker, []);
  });

  it('matches live player & interactive AI TN 8 (vs old 6) against a hull-down covered defender while keeping compact Short/Direct serialization only on complete-game AI', () => {
    const grid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
    const session = buildWeaponAttackSession({
      units: baseUnits,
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

    const playerSession = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weaponIds: ['ml-1'],
      grid,
      targetHex: { q: 2, r: 0 },
    });
    const volleySession = applyInteractiveSessionVolley(
      {
        session,
        weaponsByUnit,
        attackerId: 'opponent-1',
        grid,
      },
      [
        {
          targetId: 'player-1',
          weaponIds: ['ml-1'],
          modesByWeaponId: { 'ml-1': 'Direct' },
        },
      ],
    );
    const liveAISession = runLiveAI(session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid,
      weaponsByUnit,
      botPlayer: new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ml-1'],
      }),
    });
    const completeAISession = runAttackPhase(
      session,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ml-1'],
      }),
      weaponsByUnit,
      new Map([['opponent-1', 4]]),
      grid,
    );

    const playerAttack = attackDeclaredPayloads(
      playerSession,
      session.events.length,
    )[0];
    const volleyAttack = attackDeclaredPayloads(
      volleySession,
      session.events.length,
    )[0];
    const liveAIAttack = attackDeclaredPayloads(
      liveAISession,
      session.events.length,
    )[0];
    const completeAIAttack = attackDeclaredPayloads(
      completeAISession,
      session.events.length,
    )[0];

    expect(playerAttack.toHitNumber).toBe(8);
    expect(completeAIAttack).toBeDefined();
    expect(completeAIAttack.toHitNumber).toBe(8);
    expect(completeAIAttack.modifiers).toEqual(playerAttack.modifiers);
    expect(
      completeAIAttack.modifiers.find((m) => m.name === 'Hull-Down')?.value,
    ).toBe(2);
    expect(
      completeAIAttack.modifiers.find((m) => m.name === 'Pilot Wounds')?.value,
    ).toBe(2);
    expect(
      completeAIAttack.modifiers.find((m) => m.name === 'Partial Cover'),
    ).toBeUndefined();

    // Compact-compatible Short/Direct uniform shot: redundant enrichment omitted on complete-game AI.
    const completeWeapon = completeAIAttack
      .weaponAttacks?.[0] as EnrichedWeaponAttack;
    expect(completeAIAttack.range).toBeUndefined();
    expect(completeWeapon.mode).toBeUndefined();
    expect(completeWeapon.rangeBracket).toBeUndefined();
    expect(completeWeapon.toHitNumber).toBeUndefined();
    expect(completeWeapon.modifiers).toBeUndefined();

    // Human single-target, human volley, and live interactive AI serialization MUST remain full.
    for (const fullAttack of [playerAttack, volleyAttack, liveAIAttack]) {
      const fullWeapon = fullAttack.weaponAttacks?.[0] as EnrichedWeaponAttack;
      expect(fullAttack.range).toBe(RangeBracket.Short);
      expect(fullWeapon.mode).toBe('Direct');
      expect(fullWeapon.rangeBracket).toBe(RangeBracket.Short);
      expect(fullWeapon.toHitNumber).toBe(8);
      expect(fullWeapon.modifiers).toEqual(playerAttack.modifiers);
    }

    // Resolution against roll 7 misses TN 8 (proves resolved TN is 8, not legacy 6).
    const resolved = resolveAllAttacks(completeAISession, fixedRoll(3, 4));
    const attackResolved = resolved.events.find(
      (event) => event.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload;
    expect(attackResolved.toHitNumber).toBe(8);
    expect(attackResolved.hit).toBe(false);
  });

  it('preserves compact payloads for other uniform Short/Direct cases (partial cover TN 7, vehicle cover eligibility TN 4, identical multi-weapon Short volley)', () => {
    const coverGrid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
    // The hill reaches the vehicle's top.
    const vehicleGrid = makeGrid(6, [
      { coord: { q: 1, r: 0 }, elevation: 1 },
      { coord: { q: 2, r: 0 }, elevation: 1 },
    ]);
    const clearGrid = makeGrid(6);
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1'), makeMediumLaser('ml-2')]],
    ]);

    // 1. Partial cover without hull-down: TN 7 (+2 wounds, +1 partial cover), compact.
    const coverSession = buildWeaponAttackSession({
      units: baseUnits,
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
    const coverResult = runAttackPhase(
      coverSession,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ml-1'],
      }),
      weaponsByUnit,
      new Map([['opponent-1', 4]]),
      coverGrid,
    );
    const coverAttack = attackDeclaredPayloads(
      coverResult,
      coverSession.events.length,
    )[0];
    expect(coverAttack.toHitNumber).toBe(7);
    expect(
      coverAttack.modifiers.find((m) => m.name === 'Partial Cover')?.value,
    ).toBe(1);
    expect(coverAttack.range).toBeUndefined();
    expect(
      (coverAttack.weaponAttacks?.[0] as EnrichedWeaponAttack).rangeBracket,
    ).toBeUndefined();

    // 2. Represented tracked Vehicle behind +1 elevation: no BattleMech partial cover -> TN 4, compact.
    const vehicleSession = buildWeaponAttackSession({
      units: [
        baseUnits[0],
        {
          id: 'player-veh',
          name: 'Scorpion Light Tank',
          side: GameSide.Player,
          unitRef: 'scorpion',
          pilotRef: 'crew-v',
          gunnery: 4,
          piloting: 5,
          unitType: UnitType.VEHICLE,
          vehicleInit: {
            motionType: GroundMotionType.TRACKED,
            originalCruiseMP: 4,
            armor: vehicleArmor,
            structure: vehicleStructure,
          },
        },
      ],
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        {
          id: 'player-veh',
          position: { q: 2, r: 0 },
          facing: Facing.Southwest,
          hullDown: true,
        },
      ],
    });
    const vehicleResult = runAttackPhase(
      vehicleSession,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-veh',
        weapons: ['ml-1'],
      }),
      weaponsByUnit,
      new Map([['opponent-1', 4]]),
      vehicleGrid,
    );
    const vehicleAttack = attackDeclaredPayloads(
      vehicleResult,
      vehicleSession.events.length,
    )[0];
    expect(vehicleAttack.toHitNumber).toBe(4);
    expect(vehicleAttack.range).toBeUndefined();

    // 3. Uniform multi-weapon Short direct volley (2 Medium Lasers at distance 2): compact & resolves both at TN 4.
    const multiShortSession = buildWeaponAttackSession({
      units: baseUnits,
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        { id: 'player-1', position: { q: 2, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const multiShortResult = runAttackPhase(
      multiShortSession,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ml-1', 'ml-2'],
      }),
      weaponsByUnit,
      new Map([['opponent-1', 4]]),
      clearGrid,
    );
    const multiShortAttack = attackDeclaredPayloads(
      multiShortResult,
      multiShortSession.events.length,
    )[0];
    expect(multiShortAttack.toHitNumber).toBe(4);
    expect(multiShortAttack.range).toBeUndefined();
    expect(multiShortAttack.weaponAttacks).toHaveLength(2);
    for (const weapon of (multiShortAttack.weaponAttacks ??
      []) as readonly EnrichedWeaponAttack[]) {
      expect(weapon.mode).toBeUndefined();
      expect(weapon.rangeBracket).toBeUndefined();
      expect(weapon.toHitNumber).toBeUndefined();
      expect(weapon.modifiers).toBeUndefined();
    }
  });

  it('retains full per-weapon detail on mixed-range volleys (Short Large Laser TN 4 + Medium Medium Laser TN 6) and resolves each weapon at its own TN', () => {
    const grid = makeGrid(8);
    const session = buildWeaponAttackSession({
      units: baseUnits,
      mapRadius: 8,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        { id: 'player-1', position: { q: 4, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeLargeLaser('ll-1'), makeMediumLaser('ml-1')]],
    ]);

    const playerAttack = attackDeclaredPayloads(
      applyInteractiveSessionAttack({
        session,
        weaponsByUnit,
        attackerId: 'opponent-1',
        targetId: 'player-1',
        weaponIds: ['ll-1', 'ml-1'],
        grid,
        targetHex: { q: 4, r: 0 },
      }),
      session.events.length,
    )[0];
    const completeSession = runAttackPhase(
      session,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ll-1', 'ml-1'],
      }),
      weaponsByUnit,
      new Map([['opponent-1', 4]]),
      grid,
    );
    const completeAttack = attackDeclaredPayloads(
      completeSession,
      session.events.length,
    )[0];

    expect(completeAttack).toEqual(playerAttack);
    expect(completeAttack.range).toBe(RangeBracket.Short);
    const weapons = (completeAttack.weaponAttacks ??
      []) as readonly EnrichedWeaponAttack[];
    expect(weapons[0]).toMatchObject({
      weaponId: 'll-1',
      rangeBracket: RangeBracket.Short,
      toHitNumber: 4,
    });
    expect(weapons[1]).toMatchObject({
      weaponId: 'ml-1',
      rangeBracket: RangeBracket.Medium,
      toHitNumber: 6,
    });
    expect(
      weapons[1].modifiers?.find((m) => m.name.toLowerCase().includes('range'))
        ?.value,
    ).toBe(2);

    // Roll 5: hits Large Laser (5 >= 4), misses Medium Laser (5 < 6).
    const resolved = resolveAllAttacks(completeSession, fixedRoll(2, 3));
    const resolvedPayloads = resolved.events
      .filter((event) => event.type === GameEventType.AttackResolved)
      .map((event) => event.payload as IAttackResolvedPayload);
    expect(resolvedPayloads).toHaveLength(2);
    expect(resolvedPayloads[0]).toMatchObject({
      weaponId: 'll-1',
      toHitNumber: 4,
      hit: true,
    });
    expect(resolvedPayloads[1]).toMatchObject({
      weaponId: 'ml-1',
      toHitNumber: 6,
      hit: false,
    });
  });

  it('retains full per-weapon detail on Short-bracket mixed minimum-range volleys (Medium Laser TN 4 + PPC min-range 3 at distance 2 -> TN 6)', () => {
    const grid = makeGrid(6);
    const session = buildWeaponAttackSession({
      units: baseUnits,
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        { id: 'player-1', position: { q: 2, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1'), makePpc('ppc-1')]],
    ]);

    const playerAttack = attackDeclaredPayloads(
      applyInteractiveSessionAttack({
        session,
        weaponsByUnit,
        attackerId: 'opponent-1',
        targetId: 'player-1',
        weaponIds: ['ml-1', 'ppc-1'],
        grid,
        targetHex: { q: 2, r: 0 },
      }),
      session.events.length,
    )[0];
    const completeAttack = attackDeclaredPayloads(
      runAttackPhase(
        session,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1', 'ppc-1'],
        }),
        weaponsByUnit,
        new Map([['opponent-1', 4]]),
        grid,
      ),
      session.events.length,
    )[0];

    expect(completeAttack).toEqual(playerAttack);
    const weapons = (completeAttack.weaponAttacks ??
      []) as readonly EnrichedWeaponAttack[];
    expect(weapons[0]).toMatchObject({
      weaponId: 'ml-1',
      rangeBracket: RangeBracket.Short,
      toHitNumber: 4,
    });
    expect(weapons[1]).toMatchObject({
      weaponId: 'ppc-1',
      rangeBracket: RangeBracket.Short,
      toHitNumber: 6,
    });
  });

  it('retains full detail for Medium-range + terrain shots and for C3 range sharing (even when C3 brings Long down to Short)', () => {
    // 1. Medium range + intervening & target light woods -> TN 8, range 'medium' retained.
    const woodsGrid = makeGrid(8, [
      { coord: { q: 2, r: 0 }, terrain: TerrainType.LightWoods },
      { coord: { q: 5, r: 0 }, terrain: TerrainType.LightWoods },
    ]);
    const woodsSession = buildWeaponAttackSession({
      units: baseUnits,
      mapRadius: 8,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        { id: 'player-1', position: { q: 5, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const mlMap = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const playerWoods = attackDeclaredPayloads(
      applyInteractiveSessionAttack({
        session: woodsSession,
        weaponsByUnit: mlMap,
        attackerId: 'opponent-1',
        targetId: 'player-1',
        weaponIds: ['ml-1'],
        grid: woodsGrid,
        targetHex: { q: 5, r: 0 },
      }),
      woodsSession.events.length,
    )[0];
    const completeWoods = attackDeclaredPayloads(
      runAttackPhase(
        woodsSession,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
        mlMap,
        new Map([['opponent-1', 4]]),
        woodsGrid,
      ),
      woodsSession.events.length,
    )[0];
    expect(completeWoods).toEqual(playerWoods);
    expect(completeWoods.toHitNumber).toBe(8);
    expect(completeWoods.range).toBe(RangeBracket.Medium);

    // 2. C3 network at distance 8 with spotter at distance 2 -> TN 4, retains range 'short' & C3 detail.
    const c3Units: readonly IGameUnit[] = [
      baseUnits[0],
      {
        id: 'opponent-spotter',
        name: 'C3 Spotter',
        side: GameSide.Opponent,
        unitRef: 'spotter',
        pilotRef: 'pilot-s',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
      },
      baseUnits[1],
    ];
    const network = createC3MasterSlaveNetwork('opfor-c3', [
      createC3Unit({
        entityId: 'opponent-1',
        teamId: GameSide.Opponent,
        role: 'master',
        position: { q: 0, r: 0 },
      }),
      createC3Unit({
        entityId: 'opponent-spotter',
        teamId: GameSide.Opponent,
        role: 'slave',
        position: { q: 6, r: 0 },
      }),
    ]);
    expect(network).not.toBeNull();
    const c3Network = addC3Network(createEmptyC3State(), network!);
    const c3Grid = makeGrid(10);
    const c3Placements: readonly IUnitPlacement[] = [
      { id: 'opponent-1', position: { q: 0, r: 0 }, facing: Facing.Northeast },
      {
        id: 'opponent-spotter',
        position: { q: 6, r: 0 },
        facing: Facing.Northeast,
      },
      { id: 'player-1', position: { q: 8, r: 0 }, facing: Facing.Southwest },
    ];
    const withC3 = buildWeaponAttackSession({
      units: c3Units,
      mapRadius: 10,
      placements: c3Placements,
      c3Network,
    });
    const withoutC3 = buildWeaponAttackSession({
      units: c3Units,
      mapRadius: 10,
      placements: c3Placements,
    });

    const playerWithC3 = attackDeclaredPayloads(
      applyInteractiveSessionAttack({
        session: withC3,
        weaponsByUnit: mlMap,
        attackerId: 'opponent-1',
        targetId: 'player-1',
        weaponIds: ['ml-1'],
        grid: c3Grid,
        targetHex: { q: 8, r: 0 },
      }),
      withC3.events.length,
    )[0];
    const completeWithC3 = attackDeclaredPayloads(
      runAttackPhase(
        withC3,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
        mlMap,
        new Map([['opponent-1', 4]]),
        c3Grid,
      ),
      withC3.events.length,
    )[0];
    const completeWithoutC3 = attackDeclaredPayloads(
      runAttackPhase(
        withoutC3,
        new ScriptedAttackBot('opponent-1', {
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
        mlMap,
        new Map([['opponent-1', 4]]),
        c3Grid,
      ),
      withoutC3.events.length,
    )[0];

    expect(completeWithC3).toEqual(playerWithC3);
    expect(completeWithC3.toHitNumber).toBe(4);
    expect(completeWithC3.range).toBe(RangeBracket.Short);
    expect(
      (completeWithC3.weaponAttacks?.[0] as EnrichedWeaponAttack).rangeBracket,
    ).toBe(RangeBracket.Short);
    expect(completeWithC3.weaponAttacks?.[0]?.toHitNumber).toBe(4);
    expect(completeWithoutC3.toHitNumber).toBe(8);
    expect(completeWithoutC3.range).toBe(RangeBracket.Long);
    expect(completeWithoutC3.weaponAttacks?.[0]).toMatchObject({
      rangeBracket: RangeBracket.Long,
      toHitNumber: 8,
    });
  });

  it('retains full detail for indirect fire (spotter + AMS mounts + Indirect mode), rejects illegal shots cleanly, and splits multi-target weaponTargets', () => {
    const blockedGrid = makeGrid(10, [
      { coord: { q: 2, r: 0 }, terrain: TerrainType.LightWoods },
      { coord: { q: 3, r: 0 }, terrain: TerrainType.HeavyWoods },
    ]);
    const indirectUnits: readonly IGameUnit[] = [
      baseUnits[0],
      {
        id: 'opponent-spotter',
        name: 'Spotter',
        side: GameSide.Opponent,
        unitRef: 'spotter',
        pilotRef: 'pilot-s',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
      },
      {
        ...baseUnits[1],
        ammoConstruction: [
          {
            binId: 'ams-bin-1',
            weaponType: 'ams',
            location: 'center_torso',
            maxRounds: 12,
            damagePerRound: 0,
            isExplosive: true,
          },
        ],
      },
    ];
    const indirectSession = buildWeaponAttackSession({
      units: indirectUnits,
      mapRadius: 10,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        {
          id: 'opponent-spotter',
          position: { q: 5, r: 1 },
          facing: Facing.North,
        },
        { id: 'player-1', position: { q: 5, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const indirectWeapons = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeLrm15('lrm-15-1')]],
      ['player-1', [makeAmsWeapon('ams-1')]],
    ]);

    const playerIndirect = applyInteractiveSessionAttack({
      session: indirectSession,
      weaponsByUnit: indirectWeapons,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weaponIds: ['lrm-15-1'],
      weaponModesByWeaponId: { 'lrm-15-1': 'Indirect' },
      selectedAMSWeaponIds: { 'lrm-15-1': 'ams-1' },
      grid: blockedGrid,
      targetHex: { q: 5, r: 0 },
    });
    const completeIndirect = runAttackPhase(
      indirectSession,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['lrm-15-1'],
        weaponModes: { 'lrm-15-1': 'Indirect' },
        selectedAMSWeaponIds: { 'lrm-15-1': 'ams-1' },
      }),
      indirectWeapons,
      new Map([['opponent-1', 4]]),
      blockedGrid,
    );

    const playerIndirectPayload = attackDeclaredPayloads(
      playerIndirect,
      indirectSession.events.length,
    )[0];
    const completeIndirectPayload = attackDeclaredPayloads(
      completeIndirect,
      indirectSession.events.length,
    )[0];
    expect(completeIndirectPayload).toEqual(playerIndirectPayload);
    expect(completeIndirectPayload.weaponAttacks?.[0]?.mode).toBe('Indirect');
    expect(
      completeIndirectPayload.selectedAMSWeaponMounts?.['lrm-15-1'],
    ).toBeDefined();
    expect(
      completeIndirect.events
        .slice(indirectSession.events.length)
        .some((e) => e.type === GameEventType.IndirectFireSpotterSelected),
    ).toBe(true);

    // Blocked LOS without spotter -> rejected cleanly, locks activation without AttackDeclared or AttackInvalid.
    const noLosSession = buildWeaponAttackSession({
      units: baseUnits,
      mapRadius: 8,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        { id: 'player-1', position: { q: 5, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const mlMap = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const noLosResult = runAttackPhase(
      noLosSession,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ml-1'],
      }),
      mlMap,
      new Map([['opponent-1', 4]]),
      blockedGrid,
    );
    expect(
      noLosResult.events
        .slice(noLosSession.events.length)
        .filter((e) => e.actorId === 'opponent-1')
        .map((e) => e.type),
    ).toEqual([GameEventType.AttackLocked]);

    // Hull-down BattleMech firing leg weapon -> rejected cleanly, locks activation.
    const legSession = buildWeaponAttackSession({
      units: baseUnits,
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
          hullDown: true,
        },
        { id: 'player-1', position: { q: 2, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const legMap = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('leg-ml', { location: 'left_leg' })]],
    ]);
    const legResult = runAttackPhase(
      legSession,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['leg-ml'],
      }),
      legMap,
      new Map([['opponent-1', 4]]),
      makeGrid(6),
    );
    expect(
      legResult.events
        .slice(legSession.events.length)
        .filter((e) => e.actorId === 'opponent-1')
        .map((e) => e.type),
    ).toEqual([GameEventType.AttackLocked]);

    // Multi-target weaponTargets: primary at distance 2 (Short, compact), secondary at distance 5 (Medium, detailed).
    const multiTargetUnits: readonly IGameUnit[] = [
      baseUnits[0],
      baseUnits[1],
      {
        id: 'player-2',
        name: 'Locust',
        side: GameSide.Player,
        unitRef: 'locust',
        pilotRef: 'pilot-t2',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
      },
    ];
    const multiTargetSession = buildWeaponAttackSession({
      units: multiTargetUnits,
      mapRadius: 8,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        { id: 'player-1', position: { q: 2, r: 0 }, facing: Facing.Southwest },
        { id: 'player-2', position: { q: 5, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const dualLaserMap = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1'), makeMediumLaser('ml-2')]],
    ]);
    const multiTargetResult = runAttackPhase(
      multiTargetSession,
      new ScriptedAttackBot('opponent-1', {
        targetId: 'player-1',
        weapons: ['ml-1', 'ml-2'],
        weaponTargets: { 'ml-1': 'player-1', 'ml-2': 'player-2' },
      }),
      dualLaserMap,
      new Map([['opponent-1', 4]]),
      makeGrid(8),
    );
    const multiPayloads = attackDeclaredPayloads(
      multiTargetResult,
      multiTargetSession.events.length,
    );
    expect(multiPayloads).toHaveLength(2);
    expect(multiPayloads[0]).toMatchObject({
      targetId: 'player-1',
      weapons: ['ml-1'],
      toHitNumber: 4,
    });
    expect(multiPayloads[0].range).toBeUndefined();
    expect(multiPayloads[1]).toMatchObject({
      targetId: 'player-2',
      weapons: ['ml-2'],
      toHitNumber: 7,
      range: RangeBracket.Medium,
    });
    expect(
      multiPayloads[0].modifiers.some((m) => m.name === 'Secondary Target'),
    ).toBe(false);
    expect(multiPayloads[1].modifiers).toContainEqual(
      expect.objectContaining({ name: 'Secondary Target', value: 1 }),
    );
  });
});
