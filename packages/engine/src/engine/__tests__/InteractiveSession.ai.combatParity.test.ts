/**
 * Phase 2 shared-rules parity tests for live AI (`InteractiveSession.ai.ts`)
 * and complete-game AI movement (`GameEngine.phases.ts`).
 *
 * Verifies:
 * 1. Live AI weapon attacks reuse the authoritative player declaration/context
 *    builder (`declareInteractiveSessionAttackGroup`) for positions, range,
 *    terrain/LOS, family cover rules, MekStation v1 defaults (pilot wounds +1,
 *    hull-down+cover replace +2 / no-cover 0), C3 networks, equipment (AMS
 *    mount resolution, weapon quirks, indirect-fire spotter), and legality.
 * 2. Both `InteractiveSession.ai.ts` and `GameEngine.phases.ts` pass
 *    `groundTurnRulesForUnit` and actual current-phase standing state
 *    (`UnitStood`) into `planMovement`.
 *
 * Pinned reference: MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - Turning & standing: `TurnStep.java:76-96`, `GetUpStep.java:62-63`,
 *   `CarefulStandStep.java:67`, `MoveStep.java:575`, `Mek.java:1397-1404`.
 * - Ranged cover / wounds (local MekStation v1 defaults diverge intentionally):
 *   `ComputeAttackerToHitMods.java:423-451`, `LosEffects.java:1142-1157`,
 *   `ComputeTerrainMods.java:155,284-308`; local decisions documented in
 *   `docs/CAMPAIGN-HOUSE-RULES.md:15-26`.
 */

import { describe, expect, it } from '@jest/globals';

import type {
  IAttackEvent,
  IMovementEvent,
  IRetreatEvent,
} from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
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
import {
  createDamageAppliedEvent,
  createPilotHitEvent,
  createUnitFellEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { runMovementPhase } from '../GameEngine.phases';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions';
import {
  runInteractiveSessionAITurn,
  type IInteractiveSessionAIContext,
} from '../InteractiveSession.ai';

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
  readonly prone?: boolean;
  readonly destroyedLocations?: readonly string[];
}

/**
 * Build a 100% event-sourced session positioned at Turn 2 Movement or
 * WeaponAttack (using Turn 1 movement + status events so all state is owned
 * by the event log with stationary movementThisTurn / 0 hexesMovedThisTurn).
 */
function buildPositionedSession(options: {
  readonly targetPhase: GamePhase.Movement | GamePhase.WeaponAttack;
  readonly units: readonly IGameUnit[];
  readonly placements: readonly IUnitPlacement[];
  readonly mapRadius?: number;
  readonly c3Network?: ReturnType<typeof addC3Network>;
  readonly emitUnitStoodInTargetMovement?: string;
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
  session = advancePhase(session); // Turn 1 Initiative -> Movement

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
    if (placement.prone) {
      session = appendEvent(
        session,
        createUnitFellEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: session.currentState.turn,
          phase: session.currentState.phase,
          unitId: placement.id,
          fallDamage: 0,
          newFacing: facing,
          pilotDamage: 0,
        }),
      );
    }
    for (const location of placement.destroyedLocations ?? []) {
      session = appendEvent(
        session,
        createDamageAppliedEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: session.currentState.turn,
          unitId: placement.id,
          location,
          damage: 20,
          armorRemaining: 0,
          structureRemaining: 0,
          locationDestroyed: true,
          phase: session.currentState.phase,
        }),
      );
    }
  }

  // Advance through Turn 1 -> Turn 2 so per-turn movement state resets cleanly
  // while positions, facings, hullDown, prone, wounds, and destroyedLocations persist.
  session = advancePhase(session); // T1 WeaponAttack
  session = advancePhase(session); // T1 PhysicalAttack
  session = advancePhase(session); // T1 Heat
  session = advancePhase(session); // T1 End
  session = advancePhase(session); // T2 Initiative
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // T2 Movement

  if (options.emitUnitStoodInTargetMovement) {
    session = appendEvent(
      session,
      createUnitStoodEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: GamePhase.Movement,
        unitId: options.emitUnitStoodInTargetMovement,
        roll: 7,
        targetNumber: 5,
      }),
    );
  }

  if (options.targetPhase === GamePhase.WeaponAttack) {
    session = advancePhase(session); // T2 WeaponAttack
  }

  return session;
}

class ScriptedAttackBot extends BotPlayer {
  constructor(
    private readonly attack: Omit<IAttackEvent['payload'], 'attackerId'>,
  ) {
    super(new SeededRandom(17));
  }

  override evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  override playAttackPhase(attacker: IAIUnitState): IAttackEvent | null {
    return {
      type: GameEventType.AttackDeclared,
      payload: {
        attackerId: attacker.unitId,
        ...this.attack,
      },
    };
  }
}

class ScriptedMoveBot extends BotPlayer {
  constructor(
    private readonly unitId: string,
    private readonly to: IHexCoordinate,
    private readonly facing: Facing,
    private readonly movementType: MovementType = MovementType.Walk,
  ) {
    super(new SeededRandom(23));
  }

  override evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  override playMovementPhase(unit: IAIUnitState): IMovementEvent | null {
    if (unit.unitId !== this.unitId) return null;
    return {
      type: GameEventType.MovementDeclared,
      payload: {
        unitId: unit.unitId,
        from: unit.position,
        to: this.to,
        facing: this.facing,
        movementType: this.movementType,
        mpUsed: 1,
        heatGenerated: 1,
      },
    };
  }
}

function runAI(
  initialSession: IGameSession,
  options: {
    readonly side: GameSide;
    readonly unitId?: string;
    readonly grid: IHexGrid;
    readonly botPlayer: BotPlayer;
    readonly weaponsByUnit?: Map<string, readonly IWeapon[]>;
    readonly movementByUnit?: Map<string, IMovementCapability>;
    readonly gunneryByUnit?: Map<string, number>;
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
    weaponsByUnit: options.weaponsByUnit ?? new Map(),
    movementByUnit: options.movementByUnit ?? new Map(),
    gunneryByUnit: options.gunneryByUnit ?? new Map(),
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
  fromIndex = 0,
): readonly IAttackDeclaredPayload[] {
  return session.events
    .slice(fromIndex)
    .filter((e) => e.type === GameEventType.AttackDeclared)
    .map((e) => e.payload as IAttackDeclaredPayload);
}

function movementDeclaredPayloads(
  session: IGameSession,
  fromIndex = 0,
): readonly IMovementDeclaredPayload[] {
  return session.events
    .slice(fromIndex)
    .filter((e) => e.type === GameEventType.MovementDeclared)
    .map((e) => e.payload as IMovementDeclaredPayload);
}

describe('Interactive AI weapon attack parity with authoritative player builder (R1)', () => {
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

  it('matches live player TN 8 (wounds +2, hull-down replace +2, no partial cover) on a hull-down BattleMech in partial cover', () => {
    const grid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
    const session = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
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
    const playerResult = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weaponIds: ['ml-1'],
      grid,
      targetHex: { q: 2, r: 0 },
    });
    const aiResult = runAI(session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid,
      weaponsByUnit,
      gunneryByUnit: new Map([['opponent-1', 4]]),
      botPlayer: new ScriptedAttackBot({
        targetId: 'player-1',
        weapons: ['ml-1'],
      }),
    });

    const playerAttack = attackDeclaredPayloads(
      playerResult,
      session.events.length,
    )[0];
    const aiAttack = attackDeclaredPayloads(aiResult, session.events.length)[0];

    expect(playerAttack.toHitNumber).toBe(8);
    expect(aiAttack).toBeDefined();
    expect(aiAttack.toHitNumber).toBe(playerAttack.toHitNumber);
    expect(aiAttack.modifiers).toEqual(playerAttack.modifiers);
    expect(aiAttack.modifiers.find((m) => m.name === 'Hull-Down')?.value).toBe(
      2,
    );
    expect(
      aiAttack.modifiers.find((m) => m.name === 'Pilot Wounds')?.value,
    ).toBe(2);
    expect(
      aiAttack.modifiers.find((m) => m.name === 'Partial Cover'),
    ).toBeUndefined();
  });

  it('keeps hull-down without partial cover at +0 (TN 6 with 2 wounds) and cover without hull-down at +1 (TN 7)', () => {
    const clearGrid = makeGrid(6);
    const coverGrid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);

    const hdNoCoverSession = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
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
    const hdNoCoverAI = attackDeclaredPayloads(
      runAI(hdNoCoverSession, {
        side: GameSide.Opponent,
        unitId: 'opponent-1',
        grid: clearGrid,
        weaponsByUnit,
        botPlayer: new ScriptedAttackBot({
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
      }),
      hdNoCoverSession.events.length,
    )[0];
    expect(hdNoCoverAI.toHitNumber).toBe(6);
    expect(
      hdNoCoverAI.modifiers.find((m) => m.name === 'Hull-Down'),
    ).toBeUndefined();

    const coverNoHdSession = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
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
    const coverNoHdAI = attackDeclaredPayloads(
      runAI(coverNoHdSession, {
        side: GameSide.Opponent,
        unitId: 'opponent-1',
        grid: coverGrid,
        weaponsByUnit,
        botPlayer: new ScriptedAttackBot({
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
      }),
      coverNoHdSession.events.length,
    )[0];
    expect(coverNoHdAI.toHitNumber).toBe(7);
    expect(
      coverNoHdAI.modifiers.find((m) => m.name === 'Partial Cover')?.value,
    ).toBe(1);
  });

  it('derives real hex range, medium bracket, intervening woods, and target woods terrain modifiers', () => {
    const grid = makeGrid(8, [
      { coord: { q: 2, r: 0 }, terrain: TerrainType.LightWoods },
      { coord: { q: 5, r: 0 }, terrain: TerrainType.LightWoods },
    ]);
    const session = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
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

    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const playerAttack = attackDeclaredPayloads(
      applyInteractiveSessionAttack({
        session,
        weaponsByUnit,
        attackerId: 'opponent-1',
        targetId: 'player-1',
        weaponIds: ['ml-1'],
        grid,
        targetHex: { q: 5, r: 0 },
      }),
      session.events.length,
    )[0];
    const aiAttack = attackDeclaredPayloads(
      runAI(session, {
        side: GameSide.Opponent,
        unitId: 'opponent-1',
        grid,
        weaponsByUnit,
        botPlayer: new ScriptedAttackBot({
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
      }),
      session.events.length,
    )[0];

    expect(playerAttack.toHitNumber).toBe(8);
    expect(aiAttack.range).toBe(RangeBracket.Medium);
    expect(aiAttack.toHitNumber).toBe(playerAttack.toHitNumber);
    expect(aiAttack.modifiers).toEqual(playerAttack.modifiers);
  });

  it('applies unit-family cover eligibility so a hull-down tracked Vehicle behind +1 elevation gets no BattleMech partial cover', () => {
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
    const vehicleUnits: readonly IGameUnit[] = [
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
    ];
    // The hill reaches the vehicle's top; a 'Mech there would have cover.
    const grid = makeGrid(6, [
      { coord: { q: 1, r: 0 }, elevation: 1 },
      { coord: { q: 2, r: 0 }, elevation: 1 },
    ]);
    const session = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
      units: vehicleUnits,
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

    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const playerAttack = attackDeclaredPayloads(
      applyInteractiveSessionAttack({
        session,
        weaponsByUnit,
        attackerId: 'opponent-1',
        targetId: 'player-veh',
        weaponIds: ['ml-1'],
        grid,
        targetHex: { q: 2, r: 0 },
      }),
      session.events.length,
    )[0];
    const aiAttack = attackDeclaredPayloads(
      runAI(session, {
        side: GameSide.Opponent,
        unitId: 'opponent-1',
        grid,
        weaponsByUnit,
        botPlayer: new ScriptedAttackBot({
          targetId: 'player-veh',
          weapons: ['ml-1'],
        }),
      }),
      session.events.length,
    )[0];

    expect(playerAttack.toHitNumber).toBe(4);
    expect(aiAttack.toHitNumber).toBe(4);
    expect(aiAttack.modifiers).toEqual(playerAttack.modifiers);
  });

  it('applies C3 network range sharing from session.currentState.c3Network and charges Long range without C3', () => {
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

    const grid = makeGrid(10);
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const placements: readonly IUnitPlacement[] = [
      { id: 'opponent-1', position: { q: 0, r: 0 }, facing: Facing.Northeast },
      {
        id: 'opponent-spotter',
        position: { q: 6, r: 0 },
        facing: Facing.Northeast,
      },
      { id: 'player-1', position: { q: 8, r: 0 }, facing: Facing.Southwest },
    ];

    const withC3 = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
      units: c3Units,
      mapRadius: 10,
      placements,
      c3Network,
    });
    const withoutC3 = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
      units: c3Units,
      mapRadius: 10,
      placements,
    });

    const playerWithC3 = attackDeclaredPayloads(
      applyInteractiveSessionAttack({
        session: withC3,
        weaponsByUnit,
        attackerId: 'opponent-1',
        targetId: 'player-1',
        weaponIds: ['ml-1'],
        grid,
        targetHex: { q: 8, r: 0 },
      }),
      withC3.events.length,
    )[0];
    const aiWithC3 = attackDeclaredPayloads(
      runAI(withC3, {
        side: GameSide.Opponent,
        unitId: 'opponent-1',
        grid,
        weaponsByUnit,
        botPlayer: new ScriptedAttackBot({
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
      }),
      withC3.events.length,
    )[0];
    const aiWithoutC3 = attackDeclaredPayloads(
      runAI(withoutC3, {
        side: GameSide.Opponent,
        unitId: 'opponent-1',
        grid,
        weaponsByUnit,
        botPlayer: new ScriptedAttackBot({
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
      }),
      withoutC3.events.length,
    )[0];

    expect(playerWithC3.toHitNumber).toBe(4);
    expect(aiWithC3.toHitNumber).toBe(4);
    expect(aiWithC3.modifiers).toEqual(playerWithC3.modifiers);
    expect(aiWithoutC3.toHitNumber).toBe(8);
  });

  it('resolves indirect fire spotters and equipment (selected AMS mounts) identically to player declarations', () => {
    const grid = makeGrid(10, [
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
    const session = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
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

    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeLrm15('lrm-15-1')]],
      ['player-1', [makeAmsWeapon('ams-1')]],
    ]);
    const playerIndirect = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weaponIds: ['lrm-15-1'],
      selectedAMSWeaponIds: { 'lrm-15-1': 'ams-1' },
      grid,
      targetHex: { q: 5, r: 0 },
    });
    const aiIndirect = runAI(session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid,
      weaponsByUnit,
      botPlayer: new ScriptedAttackBot({
        targetId: 'player-1',
        weapons: ['lrm-15-1'],
        selectedAMSWeaponIds: { 'lrm-15-1': 'ams-1' },
      }),
    });

    const playerPayload = attackDeclaredPayloads(
      playerIndirect,
      session.events.length,
    )[0];
    const aiPayload = attackDeclaredPayloads(
      aiIndirect,
      session.events.length,
    )[0];
    expect(aiPayload).toBeDefined();
    expect(aiPayload.toHitNumber).toBe(playerPayload.toHitNumber);
    expect(aiPayload.modifiers).toEqual(playerPayload.modifiers);
    expect(aiPayload.selectedAMSWeaponMounts).toEqual(
      playerPayload.selectedAMSWeaponMounts,
    );
    expect(aiPayload.selectedAMSWeaponMounts?.['lrm-15-1']).toBeDefined();

    // The same defender cannot promise a single-use mount to another volley
    // while the first declaration is still pending.
    const second = applyInteractiveSessionAttack({
      session: playerIndirect,
      weaponsByUnit: new Map([
        ...weaponsByUnit,
        ['opponent-spotter', [makeLrm15('second-lrm')]],
      ]),
      attackerId: 'opponent-spotter',
      targetId: 'player-1',
      weaponIds: ['second-lrm'],
      selectedAMSWeaponIds: { 'second-lrm': 'ams-1' },
      grid,
      targetHex: { q: 5, r: 0 },
    });
    expect(second.events.slice(playerIndirect.events.length)).toContainEqual(
      expect.objectContaining({
        type: GameEventType.AttackInvalid,
        payload: expect.objectContaining({
          reason: 'InvalidTarget',
          weaponId: 'second-lrm',
          details: expect.stringMatching(/AMS/i),
        }),
      }),
    );
    expect(
      aiIndirect.events
        .slice(session.events.length)
        .some((e) => e.type === GameEventType.IndirectFireSpotterSelected),
    ).toBe(true);
  });

  it('rejects illegal AI shots (blocked LOS without spotter, hull-down leg weapons) cleanly and still locks activation', () => {
    const blockedGrid = makeGrid(8, [
      { coord: { q: 2, r: 0 }, terrain: TerrainType.LightWoods },
      { coord: { q: 3, r: 0 }, terrain: TerrainType.HeavyWoods },
    ]);
    const losSession = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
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
    const losResult = runAI(losSession, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: blockedGrid,
      weaponsByUnit: mlMap,
      botPlayer: new ScriptedAttackBot({
        targetId: 'player-1',
        weapons: ['ml-1'],
      }),
    });
    expect(
      losResult.events.slice(losSession.events.length).map((e) => e.type),
    ).toEqual([GameEventType.AttackLocked]);

    // Hull-down BattleMech firing a leg-mounted weapon
    const clearGrid = makeGrid(6);
    const legSession = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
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
    const legResult = runAI(legSession, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: clearGrid,
      weaponsByUnit: legMap,
      botPlayer: new ScriptedAttackBot({
        targetId: 'player-1',
        weapons: ['leg-ml'],
      }),
    });
    expect(
      legResult.events.slice(legSession.events.length).map((e) => e.type),
    ).toEqual([GameEventType.AttackLocked]);
  });
});

describe('AI movement groundTurnRulesForUnit & standing condition parity', () => {
  function makeMovementUnits(isTripod = false): readonly IGameUnit[] {
    return [
      {
        id: 'opponent-1',
        name: 'Ares',
        side: GameSide.Opponent,
        unitRef: 'ares',
        pilotRef: 'pilot-m',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
        ...(isTripod ? { isTripod: true } : {}),
      },
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas',
        pilotRef: 'pilot-o',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
      },
    ];
  }

  function setupMovementScenario(options: {
    readonly isTripod?: boolean;
    readonly destroyedLocations?: readonly string[];
    readonly emitUnitStoodThisTurn?: boolean;
    readonly prone?: boolean;
  }): {
    readonly session: IGameSession;
    readonly grid: IHexGrid;
    readonly targetHex: IHexCoordinate;
  } {
    const grid = makeGrid(6);
    const session = buildPositionedSession({
      targetPhase: GamePhase.Movement,
      units: makeMovementUnits(options.isTripod),
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.North,
          prone: options.prone,
          destroyedLocations: options.destroyedLocations,
        },
        {
          id: 'player-1',
          position: { q: 4, r: 0 },
          facing: Facing.South,
        },
      ],
      ...(options.emitUnitStoodThisTurn
        ? { emitUnitStoodInTargetMovement: 'opponent-1' }
        : {}),
    });
    // Facing North (0), moving South to (0, 1) requires 3 consecutive turns before entering (0, 1).
    return { session, grid, targetHex: { q: 0, r: 1 } };
  }

  it('charges intact tripod only 1 MP for consecutive turns (2 MP total) and rejects a damaged-leg tripod in both AI movement runners', () => {
    const cap: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const movementByUnit = new Map([['opponent-1', cap]]);

    const intact = setupMovementScenario({
      isTripod: true,
      destroyedLocations: [],
    });
    const intactInteractive = runAI(intact.session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: intact.grid,
      movementByUnit,
      botPlayer: new ScriptedMoveBot(
        'opponent-1',
        intact.targetHex,
        Facing.South,
      ),
    });
    const intactComplete = runMovementPhase(
      intact.session,
      intact.grid,
      new ScriptedMoveBot('opponent-1', intact.targetHex, Facing.South),
      new Map(),
      movementByUnit,
      new Map(),
    );

    expect(
      movementDeclaredPayloads(
        intactInteractive,
        intact.session.events.length,
      )[0],
    ).toMatchObject({ unitId: 'opponent-1', to: intact.targetHex, mpUsed: 2 });
    expect(
      movementDeclaredPayloads(intactComplete, intact.session.events.length)[0],
    ).toMatchObject({ unitId: 'opponent-1', to: intact.targetHex, mpUsed: 2 });

    // Damaged leg loses the tripod consecutive-turn benefit (Mek.java:1397-1403):
    // 3 turns + 1 step = 4 MP > walkMP 2 -> rejected in both runners.
    const badLeg = setupMovementScenario({
      isTripod: true,
      destroyedLocations: ['center_leg'],
    });
    const badLegInteractive = runAI(badLeg.session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: badLeg.grid,
      movementByUnit,
      botPlayer: new ScriptedMoveBot(
        'opponent-1',
        badLeg.targetHex,
        Facing.South,
      ),
    });
    const badLegComplete = runMovementPhase(
      badLeg.session,
      badLeg.grid,
      new ScriptedMoveBot('opponent-1', badLeg.targetHex, Facing.South),
      new Map(),
      movementByUnit,
      new Map(),
    );

    expect(
      movementDeclaredPayloads(badLegInteractive, badLeg.session.events.length),
    ).toHaveLength(0);
    expect(
      movementDeclaredPayloads(badLegComplete, badLeg.session.events.length),
    ).toHaveLength(0);
  });

  it('retains the stand cost with free pre-step turns and otherwise charges normal turns', () => {
    const cap: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
    const movementByUnit = new Map([['opponent-1', cap]]);

    const stood = setupMovementScenario({
      prone: true,
      emitUnitStoodThisTurn: true,
    });
    const stoodInteractive = runAI(stood.session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: stood.grid,
      movementByUnit,
      botPlayer: new ScriptedMoveBot(
        'opponent-1',
        stood.targetHex,
        Facing.South,
      ),
    });
    const stoodComplete = runMovementPhase(
      stood.session,
      stood.grid,
      new ScriptedMoveBot('opponent-1', stood.targetHex, Facing.South),
      new Map(),
      movementByUnit,
      new Map(),
    );

    // GetUpStep.java:62-63 charges 2 MP once. The initial turn is free
    // (TurnStep.java:78), leaving one of three MP for entry.
    expect(
      movementDeclaredPayloads(
        stoodInteractive,
        stood.session.events.length,
      )[0],
    ).toMatchObject({ unitId: 'opponent-1', to: stood.targetHex, mpUsed: 3 });
    expect(
      movementDeclaredPayloads(stoodComplete, stood.session.events.length)[0],
    ).toMatchObject({ unitId: 'opponent-1', to: stood.targetHex, mpUsed: 3 });

    // An upright unit that did not stand needs 3 turns + 1 entry, over its 3 MP.
    const notStood = setupMovementScenario({
      prone: false,
      emitUnitStoodThisTurn: false,
    });
    const notStoodInteractive = runAI(notStood.session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: notStood.grid,
      movementByUnit,
      botPlayer: new ScriptedMoveBot(
        'opponent-1',
        notStood.targetHex,
        Facing.South,
      ),
    });
    const notStoodComplete = runMovementPhase(
      notStood.session,
      notStood.grid,
      new ScriptedMoveBot('opponent-1', notStood.targetHex, Facing.South),
      new Map(),
      movementByUnit,
      new Map(),
    );

    expect(
      movementDeclaredPayloads(
        notStoodInteractive,
        notStood.session.events.length,
      ),
    ).toHaveLength(0);
    expect(
      movementDeclaredPayloads(
        notStoodComplete,
        notStood.session.events.length,
      ),
    ).toHaveLength(0);
  });
});
