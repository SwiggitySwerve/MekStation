/**
 * Focused cross-pipeline spotter eligibility, operability, airborne/altitude/offMap,
 * occupied LOS, explicit-options, and direct-vs-spotter LOS parity tests.
 *
 * Covers the consolidated represented-spotter owner shared across:
 * - `packages/engine/src/engine/InteractiveSession.indirectFire.ts` (`computeIndirectFireContext`, `lineOfSightOptionsFromGameState`)
 * - `packages/engine/src/utils/gameplay/combatProjection.indirectFire.ts` (`deriveIndirectFireProjection`, `deriveIndirectFireUnavailableReason`)
 * - `packages/engine/src/simulation/runner/phases/weaponAttackLineOfSight.ts` (`validateLineOfSightForAttack`)
 * - `packages/engine/src/utils/gameplay/indirectFire.ts` (`isEligibleSpotter`, `resolveIndirectFire`)
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json` `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/units/Entity.java:2296-2306` (`isActive`)
 * - `megamek/src/megamek/common/units/Entity.java:11287-11293` (`canSpot`: `isActive() && !isOffBoard() && !sprinting && !isEvading()`)
 * - `megamek/src/megamek/common/units/Entity.java:12389-12391` (`isOffBoard`)
 * - `megamek/src/megamek/common/units/Entity.java:15944-15948` (`isAirborne`)
 * - `megamek/src/megamek/common/units/Crew.java:1269-1280` (`Crew.isActive`)
 * - `megamek/src/megamek/common/units/Aero.java:2698-2709` (`Aero.canSpot`)
 * - `megamek/src/megamek/common/units/Tank.java:2377-2379` (`Tank.canSpot`: `getStunnedTurns() == 0`)
 * - `megamek/src/megamek/common/compute/Compute.java:2851-2875` (`getSpotterMovementModifier`: Infantry 0)
 * - `megamek/src/megamek/common/LosEffects.java:686-695` (`attacker.isOffBoard() || target.isOffBoard()`)
 * - `megamek/src/megamek/common/LosEffects.java:1536-1548` (grounded DropShips block LOS; airborne/off-board excluded)
 * - `openspec/specs/aerospace-deployment/spec.md:232` (indirect fire rejected against airborne targets)
 */

import type {
  IGameEvent,
  IGameState,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';
import type { IAirborneAeroSpottingEquipment } from '@/utils/gameplay/indirectFire';

import {
  computeIndirectFireContext,
  lineOfSightOptionsFromGameState,
} from '@/engine/InteractiveSession.indirectFire';
import { validateLineOfSightForAttack } from '@/simulation/runner/phases/weaponAttackLineOfSight';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  TerrainType,
  TokenUnitType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION } from '@/utils/gameplay/aerospace/groundToAir';
import {
  createAerospaceCombatState,
  type AerospaceAirborneState,
} from '@/utils/gameplay/aerospace/state';
import { deriveTurnWeaponUsageForAllUnits } from '@/utils/gameplay/attackResolutionLifecycle';
import {
  deriveIndirectFireProjection,
  deriveIndirectFireUnavailableReason,
} from '@/utils/gameplay/combatProjection.indirectFire';
import { resolveCombatLineOfSightContext } from '@/utils/gameplay/combatProjection.los';
import {
  createAttackDeclaredEvent,
  createAttackInvalidEvent,
  createAMSInterceptionEvent,
} from '@/utils/gameplay/gameEvents';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  ECM_NULLIFIED_TAG_INDIRECT_FIRE_BLOCKED_REASON,
  isEligibleSpotter,
  resolveIndirectFire,
  resolveIndirectFireWithSemiGuided,
  spotterHasLOS,
} from '@/utils/gameplay/indirectFire';
import { InfantryMorale } from '@/utils/gameplay/infantry/state';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { isGroundedUnit } from '@/utils/gameplay/lineOfSight.terrain';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
  occupantId: string | null = null,
): IHex {
  return { coord: { q, r }, occupantId, terrain, elevation };
}

function makeGrid(overrides: readonly IHex[] = [], radius = 6): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q += 1) {
    for (let r = -radius; r <= radius; r += 1) {
      if (Math.abs(q + r) <= radius) {
        hexes.set(`${q},${r}`, makeHex(q, r));
      }
    }
  }
  for (const hex of overrides) {
    hexes.set(coordToKey(hex.coord), hex);
  }
  return { config: { radius }, hexes };
}

function makeBlockedHillGrid(extra: readonly IHex[] = []): IHexGrid {
  return makeGrid([makeHex(2, 0, TerrainType.Clear, 4), ...extra]);
}

function makeAeroCombatState(overrides: {
  readonly altitude: number;
  readonly airborneState: AerospaceAirborneState;
  readonly offMap?: boolean;
  readonly destroyed?: boolean;
  readonly crewStunned?: boolean;
}) {
  const state = createAerospaceCombatState({
    maxSI: 10,
    armorByArc: { nose: 20, leftSide: 20, rightSide: 20, aft: 20 },
    heatSinks: 20,
    fuelPoints: 100,
    safeThrust: 3,
    maxThrust: 5,
    altitude: overrides.altitude,
    airborneState: overrides.airborneState,
  });
  state.offMap = overrides.offMap ?? false;
  state.destroyed = overrides.destroyed ?? false;
  state.crewStunned = overrides.crewStunned ?? false;
  return { kind: 'aero' as const, state };
}

function makeVehicleCombatState(
  unitId: string,
  overrides: {
    readonly crewStunnedPhases?: number;
    readonly destroyed?: boolean;
  } = {},
) {
  return {
    kind: 'vehicle' as const,
    state: {
      unitId,
      motionType: GroundMotionType.TRACKED,
      armor: {},
      structure: {},
      destroyedLocations: [],
      motive: {
        originalCruiseMP: 4,
        penaltyMP: 0,
        immobilized: false,
        sinking: false,
        turretLocked: false,
        engineHits: 0,
        driverHits: 0,
        commanderHits: 0,
        crewStunnedPhases: overrides.crewStunnedPhases ?? 0,
      },
      turretLock: { primaryLocked: false, secondaryLocked: false },
      destroyed: overrides.destroyed ?? false,
    },
  };
}

function makeInfantryCombatState(
  overrides: {
    readonly routed?: boolean;
    readonly survivingTroopers?: number;
    readonly destroyed?: boolean;
  } = {},
) {
  return {
    kind: 'platoon' as const,
    state: {
      startingTroopers: 28,
      survivingTroopers: overrides.survivingTroopers ?? 28,
      armorKit: 'none' as never,
      morale: overrides.routed ? InfantryMorale.ROUTED : InfantryMorale.NORMAL,
      pinned: false,
      routed: overrides.routed ?? false,
      moraleCheckPending: false,
      fieldGunOperational: false,
      fieldGunCrew: 0,
      fieldGunAmmo: 0,
      antiMechCommitted: false,
      hasAntiMechTraining: false,
      destroyed: overrides.destroyed ?? false,
    },
  };
}

function makeSquadCombatState(unitId: string) {
  return {
    kind: 'squad' as const,
    state: {
      unitId,
      squadSize: 4,
      troopers: [{ alive: true, armorRemaining: 10, equipmentDestroyed: [] }],
      legAttackCommitted: false,
      mimeticActiveThisTurn: false,
      stealthKind: 'none' as const,
      hasMagneticClamp: false,
      hasVibroClaws: false,
      vibroClawCount: 0,
      destroyed: false,
    },
  };
}

function makeUnit(
  id: string,
  side: GameSide,
  position: IHexCoordinate,
  overrides: Partial<IUnitGameState> & {
    readonly airborneAeroSpottingEquipment?: IAirborneAeroSpottingEquipment;
  } = {},
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.Southeast,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { head: 9 },
    structure: { head: 3 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    shutdown: false,
    hasRetreated: false,
    hasEjected: false,
    lockState: LockState.Pending,
    ...overrides,
  } as IUnitGameState;
}

function makeGameState(units: readonly IUnitGameState[]): IGameState {
  const map: Record<string, IUnitGameState> = {};
  for (const unit of units) {
    map[unit.id] = unit;
  }
  return {
    gameId: 'spotter-parity-test',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: map,
    turnEvents: [],
  };
}

function makeAttackerToken(unit: IUnitGameState): IUnitToken {
  return {
    unitId: unit.id,
    name: unit.id,
    side: unit.side,
    position: unit.position,
    facing: unit.facing,
    isSelected: true,
    isValidTarget: false,
    isDestroyed: unit.destroyed,
    designation: unit.id.toUpperCase(),
    unitType:
      unit.combatState?.kind === 'aero'
        ? TokenUnitType.Aerospace
        : TokenUnitType.Mech,
    altitude:
      unit.combatState?.kind === 'aero' ? unit.combatState.state.altitude : 0,
  } as IUnitToken;
}

function evaluateAcrossAllThreePipelines(options: {
  readonly state: IGameState;
  readonly events?: readonly IGameEvent[];
  readonly grid: IHexGrid;
  readonly attackerId?: string;
  readonly targetId?: string;
  readonly weaponId?: string;
  readonly optionalRules?: readonly string[];
  readonly directLosBlocked?: boolean;
}) {
  const attackerId = options.attackerId ?? 'a1';
  const targetId = options.targetId ?? 't1';
  const weaponId = options.weaponId ?? 'lrm-15';
  const attackerUnit = options.state.units[attackerId]!;
  const targetUnit = options.state.units[targetId]!;
  const events = [...(options.events ?? [])];
  const attackingUnitIds =
    options.events &&
    deriveTurnWeaponUsageForAllUnits(
      events,
      options.state.turn,
      options.state.units,
    ).attackingUnitIds;

  const interactive = computeIndirectFireContext({
    attackingUnitIds,
    attackerId,
    weaponId,
    targetHex: targetUnit.position,
    gameState: options.state,
    grid: options.grid,
    targetEntityId: targetId,
    optionalRules: options.optionalRules,
  });

  const projection = deriveIndirectFireProjection({
    attackingUnitIds,
    attacker: makeAttackerToken(attackerUnit),
    combatState: options.state,
    targetHex: targetUnit.position,
    targetUnitId: targetId,
    indirectWeapons: [{ id: weaponId, name: weaponId }],
    directLosBlocked: options.directLosBlocked ?? true,
    grid: options.grid,
    optionalRules: options.optionalRules,
  });

  const runner = validateLineOfSightForAttack({
    currentState: options.state,
    events,
    gameId: options.state.gameId,
    grid: options.grid,
    unitId: attackerId,
    targetId,
    weaponId,
    attackerPosition: attackerUnit.position,
    targetPosition: targetUnit.position,
    optionalRules: options.optionalRules,
  });

  return { interactive, projection, runner, runnerEvents: events };
}

describe('Consolidated indirect-fire spotter eligibility and LOS parity', () => {
  // MegaMek 48fcb2f64a1b, Entity.java:11990–11998 and ComputeToHit.java:1695–1699.
  it.each(['pending', 'rejected', 'reactive', 'previous-turn'] as const)(
    'derives the spotter penalty from %s activity without rewriting the recorded state',
    (activity) => {
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          's1',
          GameSide.Player,
          { q: 4, r: -1 },
          {
            weaponsFiredThisTurn: activity === 'reactive' ? ['ams-1'] : [],
          },
        ),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);
      const events =
        activity === 'reactive'
          ? [
              createAMSInterceptionEvent(state.gameId, 1, 1, {
                defenderId: 's1',
                targetId: 's1',
                attackerId: 't1',
                incomingWeaponId: 'lrm-10',
                amsWeaponId: 'ams-1',
                resolution: 'cluster-table',
                incomingProjectiles: 6,
                projectilesIntercepted: 4,
                projectilesRemaining: 2,
                ammoConsumed: 1,
                roll: [3, 4],
                clusterRoll: 7,
                clusterModifier: -4,
                modifiedClusterRoll: 3,
              }),
            ]
          : [
              createAttackDeclaredEvent(
                state.gameId,
                1,
                activity === 'previous-turn' ? 0 : 1,
                's1',
                't1',
                ['ml-1'],
                4,
                [],
              ),
            ];
      if (activity === 'rejected') {
        events.push(
          createAttackInvalidEvent(
            state.gameId,
            2,
            1,
            's1',
            't1',
            'OutOfAmmo',
            'ml-1',
          ),
        );
      }
      const before = JSON.stringify({ state, events });
      const { interactive, projection, runner } =
        evaluateAcrossAllThreePipelines({
          state,
          grid: makeBlockedHillGrid(),
          events,
        });
      for (const result of [
        interactive,
        projection,
        runner.indirectFireResolution,
      ]) {
        expect(result).toMatchObject({
          spotterId: 's1',
          spotterAttackedThisTurn: activity === 'pending',
          toHitPenalty: activity === 'pending' ? 2 : 1,
        });
      }
      expect(JSON.stringify({ state, events })).toBe(before);
    },
  );
  describe('Control: valid stationary ground spotter agrees across all three pipelines', () => {
    it('elects the same operational stationary spotter with penalty +1 across Interactive, Projection, and Runner', () => {
      const grid = makeBlockedHillGrid();
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit('s1', GameSide.Player, { q: 4, r: -1 }),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);

      const { interactive, projection, runner } =
        evaluateAcrossAllThreePipelines({ state, grid, optionalRules: [] });

      expect(interactive).toMatchObject({
        permitted: true,
        isIndirect: true,
        spotterId: 's1',
        basis: 'los',
        toHitPenalty: 1,
      });
      expect(projection).toMatchObject({
        available: true,
        spotterId: 's1',
        basis: 'los',
        toHitPenalty: 1,
      });
      expect(runner.permitted).toBe(true);
      expect(runner.indirectFireResolution).toMatchObject({
        permitted: true,
        isIndirect: true,
        spotterId: 's1',
        basis: 'los',
        toHitPenalty: 1,
      });
    });
  });

  describe('Operability parity (unitOperability.canAct & family stun/destroyed)', () => {
    it.each([
      ['pilotConscious: false', { pilotConscious: false }],
      ['hasEjected: true', { hasEjected: true }],
      ['hasRetreated: true', { hasRetreated: true }],
      ['shutdown: true', { shutdown: true }],
      ['destroyed: true', { destroyed: true }],
      [
        'vehicle crew stunned (Tank.java:2377-2379)',
        {
          unitType: UnitType.VEHICLE,
          combatState: makeVehicleCombatState('s1', { crewStunnedPhases: 1 }),
        },
      ],
      [
        'aero crew stunned',
        {
          unitType: UnitType.AEROSPACE,
          combatState: makeAeroCombatState({
            altitude: 0,
            airborneState: 'grounded',
            crewStunned: true,
          }),
        },
      ],
      [
        'aero combatState.destroyed: true',
        {
          unitType: UnitType.AEROSPACE,
          combatState: makeAeroCombatState({
            altitude: 0,
            airborneState: 'grounded',
            destroyed: true,
          }),
        },
      ],
      [
        'infantry platoon routed',
        {
          unitType: UnitType.INFANTRY,
          combatState: makeInfantryCombatState({ routed: true }),
        },
      ],
    ] as const)(
      'rejects inoperable spotter (%s) across Interactive, Projection, and Runner',
      (_label, spotterOverrides) => {
        const grid = makeBlockedHillGrid();
        const state = makeGameState([
          makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
          makeUnit('s1', GameSide.Player, { q: 4, r: -1 }, spotterOverrides),
          makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
        ]);

        const { interactive, projection, runner } =
          evaluateAcrossAllThreePipelines({ state, grid, optionalRules: [] });

        expect(interactive.permitted).toBe(false);
        expect(interactive.spotterId).toBeNull();
        expect(projection).toBeUndefined();
        expect(runner.permitted).toBe(false);
      },
    );
  });

  describe('Sprint, Evade, and Infantry movement-penalty parity', () => {
    // MegaMek 48fcb2f64a1b, Entity.java:11287-11293 and Compute.java:2851-2875.
    it.each([
      ['stood still', MovementType.Stationary, 1],
      ['walked', MovementType.Walk, 2],
      ['ran', MovementType.Run, 3],
      ['jumped', MovementType.Jump, 4],
    ] as const)(
      'lets a unit that %s spot with its movement penalty',
      (_label, movementThisTurn, toHitPenalty) => {
        const state = makeGameState([
          makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
          makeUnit(
            's1',
            GameSide.Player,
            { q: 4, r: -1 },
            { movementThisTurn },
          ),
          makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
        ]);

        const { interactive, projection, runner, runnerEvents } =
          evaluateAcrossAllThreePipelines({
            state,
            grid: makeBlockedHillGrid(),
          });

        for (const result of [
          interactive,
          projection,
          runner.indirectFireResolution,
        ]) {
          expect(result).toMatchObject({
            basis: 'los',
            spotterId: 's1',
            toHitPenalty,
          });
        }
        expect(runner.permitted).toBe(true);
        expect(runnerEvents).toHaveLength(0);
      },
    );

    // MegaMek charges no spotter movement for a beacon shot
    // (ComputeToHit.java:366-372,1690).
    it('uses the beacon when the only spotter ran', () => {
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          's1',
          GameSide.Player,
          { q: 4, r: -1 },
          { movementThisTurn: MovementType.Run },
        ),
        makeUnit(
          't1',
          GameSide.Opponent,
          { q: 4, r: 0 },
          { narcedBy: [GameSide.Player] },
        ),
      ]);

      const { interactive, projection, runner } =
        evaluateAcrossAllThreePipelines({ state, grid: makeBlockedHillGrid() });

      for (const result of [
        interactive,
        projection,
        runner.indirectFireResolution,
      ]) {
        expect(result).toMatchObject({
          basis: 'narc',
          spotterId: null,
          toHitPenalty: 1,
        });
      }
    });

    it.each([
      ['sprintedThisTurn', { sprintedThisTurn: true }],
      ['isEvading', { isEvading: true }],
    ] as const)(
      'rejects %s spotter across Interactive, Projection, and Runner',
      (_label, spotterOverrides) => {
        const grid = makeBlockedHillGrid();
        const state = makeGameState([
          makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
          makeUnit('s1', GameSide.Player, { q: 4, r: -1 }, spotterOverrides),
          makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
        ]);

        const { interactive, projection, runner } =
          evaluateAcrossAllThreePipelines({ state, grid, optionalRules: [] });

        expect(interactive.permitted).toBe(false);
        expect(projection).toBeUndefined();
        expect(runner.permitted).toBe(false);
      },
    );

    it.each([
      [
        'platoon combatState',
        {
          unitType: UnitType.INFANTRY,
          combatState: makeInfantryCombatState(),
        },
      ],
      [
        'battle armor squad combatState',
        {
          unitType: UnitType.BATTLE_ARMOR,
          combatState: makeSquadCombatState('s1'),
        },
      ],
      [
        'infantry unitType without combatState',
        { unitType: UnitType.INFANTRY },
      ],
    ] as const)(
      'applies zero spotter movement penalty for walking infantry/BA (%s) across all three pipelines',
      (_label, spotterOverrides) => {
        const grid = makeBlockedHillGrid();
        const state = makeGameState([
          makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
          makeUnit(
            's1',
            GameSide.Player,
            { q: 4, r: -1 },
            {
              movementThisTurn: MovementType.Walk,
              ...spotterOverrides,
            },
          ),
          makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
        ]);

        const { interactive, projection, runner } =
          evaluateAcrossAllThreePipelines({ state, grid, optionalRules: [] });

        expect(interactive).toMatchObject({
          permitted: true,
          spotterId: 's1',
          toHitPenalty: 1,
        });
        expect(projection).toMatchObject({
          available: true,
          spotterId: 's1',
          toHitPenalty: 1,
        });
        expect(runner.permitted).toBe(true);
        expect(runner.indirectFireResolution).toMatchObject({
          spotterId: 's1',
          toHitPenalty: 1,
        });
      },
    );
  });

  describe('Airborne aerospace, altitude, and offMap parity', () => {
    it('rejects airborne aerospace spotter (altitude > 0) without recon/imager gear across all three pipelines', () => {
      const grid = makeBlockedHillGrid();
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          'aero-spotter',
          GameSide.Player,
          { q: 4, r: -1 },
          {
            unitType: UnitType.AEROSPACE,
            combatState: makeAeroCombatState({
              altitude: 3,
              airborneState: 'airborne',
            }),
          },
        ),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);

      const { interactive, projection, runner } =
        evaluateAcrossAllThreePipelines({ state, grid, optionalRules: [] });

      expect(interactive.permitted).toBe(false);
      expect(projection).toBeUndefined();
      expect(runner.permitted).toBe(false);
    });

    it('rejects taking-off aerospace spotter (altitude 0, airborneState taking-off) without spotting gear across all three pipelines', () => {
      const grid = makeBlockedHillGrid();
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          'aero-takeoff',
          GameSide.Player,
          { q: 4, r: -1 },
          {
            unitType: UnitType.AEROSPACE,
            combatState: makeAeroCombatState({
              altitude: 0,
              airborneState: 'taking-off',
            }),
          },
        ),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);

      const { interactive, projection, runner } =
        evaluateAcrossAllThreePipelines({ state, grid, optionalRules: [] });

      expect(interactive.permitted).toBe(false);
      expect(projection).toBeUndefined();
      expect(runner.permitted).toBe(false);
    });

    it('permits airborne aerospace spotter with represented infrared imager and grounded aerospace spotter across all three pipelines', () => {
      const grid = makeBlockedHillGrid();
      const airborneWithImagerState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          'aero-recon',
          GameSide.Player,
          { q: 4, r: -1 },
          {
            unitType: UnitType.AEROSPACE,
            combatState: makeAeroCombatState({
              altitude: 4,
              airborneState: 'airborne',
            }),
            airborneAeroSpottingEquipment: { infraredImager: true },
          },
        ),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);

      const reconRes = evaluateAcrossAllThreePipelines({
        state: airborneWithImagerState,
        grid,
        optionalRules: [],
      });
      expect(reconRes.interactive).toMatchObject({
        permitted: true,
        spotterId: 'aero-recon',
        basis: 'los',
      });
      expect(reconRes.projection).toMatchObject({
        available: true,
        spotterId: 'aero-recon',
        basis: 'los',
      });
      expect(reconRes.runner.permitted).toBe(true);
      expect(reconRes.runner.indirectFireResolution?.spotterId).toBe(
        'aero-recon',
      );

      const groundedAeroState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          'aero-grounded',
          GameSide.Player,
          { q: 4, r: -1 },
          {
            unitType: UnitType.AEROSPACE,
            combatState: makeAeroCombatState({
              altitude: 0,
              airborneState: 'grounded',
            }),
          },
        ),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);

      const groundedRes = evaluateAcrossAllThreePipelines({
        state: groundedAeroState,
        grid,
        optionalRules: [],
      });
      expect(groundedRes.interactive).toMatchObject({
        permitted: true,
        spotterId: 'aero-grounded',
      });
      expect(groundedRes.projection).toMatchObject({
        available: true,
        spotterId: 'aero-grounded',
      });
      expect(groundedRes.runner.permitted).toBe(true);
    });

    it('rejects offMap aerospace spotter even with reconCamera and altitude 0 across all three pipelines', () => {
      const grid = makeBlockedHillGrid();
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          'aero-offmap',
          GameSide.Player,
          { q: 4, r: -1 },
          {
            unitType: UnitType.AEROSPACE,
            isAirborne: false,
            combatState: makeAeroCombatState({
              altitude: 0,
              airborneState: 'grounded',
              offMap: true,
            }),
            airborneAeroSpottingEquipment: { reconCamera: true },
          },
        ),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);

      const { interactive, projection, runner } =
        evaluateAcrossAllThreePipelines({ state, grid, optionalRules: [] });

      expect(interactive.permitted).toBe(false);
      expect(projection).toBeUndefined();
      expect(runner.permitted).toBe(false);
    });

    it('rejects airborne aerospace attacker and airborne aerospace target for indirect fire across all three pipelines', () => {
      const grid = makeBlockedHillGrid();
      const airborneAttackerState = makeGameState([
        makeUnit(
          'a1',
          GameSide.Player,
          { q: 0, r: 0 },
          {
            unitType: UnitType.AEROSPACE,
            combatState: makeAeroCombatState({
              altitude: 2,
              airborneState: 'airborne',
            }),
          },
        ),
        makeUnit('s1', GameSide.Player, { q: 4, r: -1 }),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);

      const airAttacker = evaluateAcrossAllThreePipelines({
        state: airborneAttackerState,
        grid,
        optionalRules: [],
      });
      expect(airAttacker.interactive.permitted).toBe(false);
      expect(airAttacker.interactive.reason).toBe(
        'Airborne units cannot use indirect fire',
      );
      expect(airAttacker.projection).toBeUndefined();
      expect(airAttacker.runner.permitted).toBe(false);

      const airborneTargetState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit('s1', GameSide.Player, { q: 4, r: -1 }),
        makeUnit(
          't1',
          GameSide.Opponent,
          { q: 4, r: 0 },
          {
            unitType: UnitType.AEROSPACE,
            combatState: makeAeroCombatState({
              altitude: 3,
              airborneState: 'airborne',
            }),
          },
        ),
      ]);

      const airTarget = evaluateAcrossAllThreePipelines({
        state: airborneTargetState,
        grid,
        optionalRules: [],
      });
      expect(airTarget.interactive.permitted).toBe(false);
      expect(airTarget.interactive.reason).toBe(
        INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION,
      );
      expect(airTarget.projection).toBeUndefined();
      expect(airTarget.runner.permitted).toBe(false);
      expect(airTarget.runner.indirectFireResolution?.reason).toBe(
        INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION,
      );
    });

    it('rejects offMap attacker or offMap target (no direct pass-through and no indirect fire) across all three pipelines', () => {
      const clearGrid = makeGrid();
      const offMapTargetState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit('s1', GameSide.Player, { q: 2, r: -1 }),
        makeUnit(
          't1',
          GameSide.Opponent,
          { q: 2, r: 0 },
          {
            unitType: UnitType.AEROSPACE,
            narcedBy: [GameSide.Player],
            combatState: makeAeroCombatState({
              altitude: 0,
              airborneState: 'grounded',
              offMap: true,
            }),
          },
        ),
      ]);

      const targetRes = evaluateAcrossAllThreePipelines({
        state: offMapTargetState,
        grid: clearGrid,
        optionalRules: [],
      });
      expect(targetRes.interactive.permitted).toBe(false);
      expect(targetRes.projection).toBeUndefined();
      expect(targetRes.runner.permitted).toBe(false);
      expect(targetRes.runner.directLosResult?.hasLOS).toBe(false);

      const offMapAttackerState = makeGameState([
        makeUnit(
          'a1',
          GameSide.Player,
          { q: 0, r: 0 },
          {
            unitType: UnitType.AEROSPACE,
            combatState: makeAeroCombatState({
              altitude: 0,
              airborneState: 'grounded',
              offMap: true,
            }),
          },
        ),
        makeUnit('s1', GameSide.Player, { q: 2, r: -1 }),
        makeUnit('t1', GameSide.Opponent, { q: 2, r: 0 }),
      ]);

      const attackerRes = evaluateAcrossAllThreePipelines({
        state: offMapAttackerState,
        grid: clearGrid,
        optionalRules: [],
      });
      expect(attackerRes.interactive.permitted).toBe(false);
      expect(attackerRes.projection).toBeUndefined();
      expect(attackerRes.runner.permitted).toBe(false);
      expect(attackerRes.runner.directLosResult?.hasLOS).toBe(false);
    });
  });

  describe('Occupied DropShip LOS, altitude/offMap occupants, explicit options, and direct vs spotter LOS', () => {
    it('lineOfSightOptionsFromGameState includes aero altitude and offMap so airborne/offMap/retreated DropShips are never treated as grounded blockers', () => {
      const state = makeGameState([
        makeUnit(
          'ds-airborne',
          GameSide.Opponent,
          { q: 1, r: 0 },
          {
            unitType: UnitType.DROPSHIP,
            combatState: makeAeroCombatState({
              altitude: 4,
              airborneState: 'airborne',
            }),
          },
        ),
        makeUnit(
          'ds-offmap',
          GameSide.Opponent,
          { q: 1, r: 1 },
          {
            unitType: UnitType.DROPSHIP,
            isAirborne: false,
            combatState: makeAeroCombatState({
              altitude: 0,
              airborneState: 'grounded',
              offMap: true,
            }),
          },
        ),
        makeUnit(
          'ds-grounded',
          GameSide.Opponent,
          { q: 1, r: -1 },
          {
            unitType: UnitType.DROPSHIP,
            combatState: makeAeroCombatState({
              altitude: 0,
              airborneState: 'grounded',
            }),
          },
        ),
        makeUnit(
          'ds-retreated',
          GameSide.Opponent,
          { q: 2, r: -1 },
          {
            unitType: UnitType.DROPSHIP,
            hasRetreated: true,
          },
        ),
      ]);

      const losOptions = lineOfSightOptionsFromGameState(state, []);
      expect(losOptions.tacOpsLosDiagram).toBe(false);
      const occupants = losOptions.occupants as Record<
        string,
        {
          altitude?: number;
          airborne?: boolean;
          grounded?: boolean;
        }
      >;

      expect(occupants['ds-airborne']?.altitude).toBe(4);
      expect(isGroundedUnit(occupants['ds-airborne']!)).toBe(false);
      expect(isGroundedUnit(occupants['ds-offmap']!)).toBe(false);
      expect(occupants['ds-grounded']?.altitude).toBe(0);
      expect(isGroundedUnit(occupants['ds-grounded']!)).toBe(true);
      expect(isGroundedUnit(occupants['ds-retreated']!)).toBe(false);
    });

    it('computeIndirectFireContext projects grounded DropShips onto raw grids for both direct LOS and spotter LOS', () => {
      // Raw grid has occupantId: null on every hex; grounded DropShips live in gameState.units.
      const rawGrid = makeGrid();
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          'ds-direct',
          GameSide.Opponent,
          { q: 1, r: 0 },
          {
            unitType: UnitType.DROPSHIP,
            combatState: makeAeroCombatState({
              altitude: 0,
              airborneState: 'grounded',
            }),
          },
        ),
        makeUnit('s-blocked', GameSide.Player, { q: 0, r: 2 }),
        makeUnit(
          'ds-spotter',
          GameSide.Opponent,
          { q: 1, r: 1 },
          {
            unitType: UnitType.DROPSHIP,
            combatState: makeAeroCombatState({
              altitude: 0,
              airborneState: 'grounded',
            }),
          },
        ),
        makeUnit(
          's-clear',
          GameSide.Player,
          { q: 2, r: -1 },
          {
            movementThisTurn: MovementType.Walk,
          },
        ),
        makeUnit('t1', GameSide.Opponent, { q: 2, r: 0 }),
      ]);

      const { interactive, projection, runner } =
        evaluateAcrossAllThreePipelines({
          state,
          grid: rawGrid,
          optionalRules: [],
        });

      // Direct LOS is blocked by ds-direct; stationary s-blocked is blocked by ds-spotter;
      // walking s-clear is elected (+2 penalty) across all 3 pipelines.
      expect(interactive).toMatchObject({
        permitted: true,
        isIndirect: true,
        spotterId: 's-clear',
        basis: 'los',
        toHitPenalty: 2,
      });
      expect(projection).toMatchObject({
        available: true,
        spotterId: 's-clear',
        basis: 'los',
        toHitPenalty: 2,
      });
      expect(runner.permitted).toBe(true);
      expect(runner.indirectFireResolution).toMatchObject({
        spotterId: 's-clear',
        toHitPenalty: 2,
      });
    });

    it('preserves explicit optionalRules, explicit pilotSpasByUnitId, unit.pilotSpas, and explicit losContext', () => {
      // Mid-path woods grid where TW non-diagram (optionalRules: []) has LOS,
      // while TacOps diagram (optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1']) blocks LOS.
      const grid = makeGrid([
        makeHex(0, 0, TerrainType.Clear, 2),
        makeHex(2, 0, TerrainType.HeavyWoods, 0),
        makeHex(3, 0, TerrainType.LightWoods, 0),
      ]);
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          's1',
          GameSide.Player,
          { q: 4, r: -1 },
          {
            movementThisTurn: MovementType.Walk,
            pilotSpas: ['forward_observer'],
          },
        ),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);

      // TW non-diagram: attacker has direct LOS -> direct pass-through.
      const twResult = computeIndirectFireContext({
        attackerId: 'a1',
        weaponId: 'lrm-15',
        targetHex: { q: 4, r: 0 },
        gameState: state,
        grid,
        targetEntityId: 't1',
        optionalRules: [],
      });
      expect(twResult).toMatchObject({
        permitted: true,
        isIndirect: false,
        spotterId: null,
        toHitPenalty: 0,
      });

      // TacOps diagram: attacker direct LOS blocked -> indirect via s1 with unit.pilotSpas FO cancelling walk (+1).
      const tacOpsResult = computeIndirectFireContext({
        attackerId: 'a1',
        weaponId: 'lrm-15',
        targetHex: { q: 4, r: 0 },
        gameState: state,
        grid,
        targetEntityId: 't1',
        optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
      });
      expect(tacOpsResult).toMatchObject({
        permitted: true,
        isIndirect: true,
        spotterId: 's1',
        toHitPenalty: 1,
        forwardObserverApplied: true,
      });

      // Explicit pilotSpasByUnitId overrides unit.pilotSpas (empty list disables FO -> +2).
      const explicitSpaOverride = computeIndirectFireContext({
        attackerId: 'a1',
        weaponId: 'lrm-15',
        targetHex: { q: 4, r: 0 },
        gameState: state,
        grid,
        pilotSpasByUnitId: { s1: [] },
        targetEntityId: 't1',
        optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
      });
      expect(explicitSpaOverride).toMatchObject({
        permitted: true,
        isIndirect: true,
        spotterId: 's1',
        toHitPenalty: 2,
        forwardObserverApplied: false,
      });

      // Explicit losContext passed to deriveIndirectFireProjection is preserved.
      const explicitLosContext = resolveCombatLineOfSightContext({
        grid: makeGrid([
          makeHex(2, 0, TerrainType.Clear, 4),
          makeHex(4, -2, TerrainType.Clear, 2),
          makeHex(4, -1, TerrainType.HeavyWoods, 0),
        ]),
        combatState: state,
        optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
      });
      const projectedWithExplicitContext = deriveIndirectFireProjection({
        attacker: makeAttackerToken(state.units.a1!),
        combatState: state,
        targetHex: { q: 4, r: 0 },
        targetUnitId: 't1',
        indirectWeapons: [{ id: 'lrm-15', name: 'LRM 15' }],
        directLosBlocked: true,
        grid,
        optionalRules: [],
        losContext: explicitLosContext,
      });
      expect(projectedWithExplicitContext).toMatchObject({
        available: true,
        spotterId: 's1',
        toHitPenalty: 1,
        forwardObserverApplied: true,
      });
    });

    it('keeps direct LOS strictly distinct from spotter LOS for intervening terrain and damageable cover providers', () => {
      // Attacker (0,0) -> target (4,0) blocked by elev-4 hill at (2,0).
      // Spotter (4,-2) -> target (4,0) passes through LightWoods + soft Building at (4,-1),
      // supplying both intervening terrain (+1) and a spotter-side damageable cover provider.
      const bldgWoods = terrainStringFromFeatures([
        { type: TerrainType.LightWoods, level: 1 },
        {
          type: TerrainType.Building,
          level: 1,
          buildingId: 'spotter-bldg',
          constructionFactor: 40,
        },
      ]);
      const grid = makeBlockedHillGrid([makeHex(4, -1, bldgWoods, 0)]);
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit('s1', GameSide.Player, { q: 4, r: -2 }),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);

      const { projection, runner } = evaluateAcrossAllThreePipelines({
        state,
        grid,
        optionalRules: [],
      });

      expect(projection?.interveningTerrainEffects).toEqual([
        expect.objectContaining({
          coord: { q: 4, r: -1 },
          terrain: TerrainType.LightWoods,
          modifier: 1,
        }),
      ]);
      expect(runner.permitted).toBe(true);
      expect(runner.directLosResult?.hasLOS).toBe(false);
      expect(runner.directLosResult?.damageableCoverProviders).toEqual([]);
      expect(runner.losResult?.hasLOS).toBe(true);
      expect(runner.losResult?.interveningTerrainEffects).toEqual([
        expect.objectContaining({
          coord: { q: 4, r: -1 },
          terrain: TerrainType.LightWoods,
          modifier: 1,
        }),
      ]);
      // Confirm spotter LOS differs from direct attacker LOS.
      const directRaw = calculateLOS({ q: 0, r: 0 }, { q: 4, r: 0 }, grid);
      expect(directRaw.hasLOS).toBe(false);
      expect(runner.losResult).not.toBe(runner.directLosResult);
    });
  });

  describe('Canonical NARC and iNARC beacon parity across pipelines', () => {
    it('recognizes canonical narcedBy across Interactive, Projection, and Runner', () => {
      const grid = makeBlockedHillGrid();
      const state = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          't1',
          GameSide.Opponent,
          { q: 4, r: 0 },
          {
            narcedBy: [GameSide.Player],
          },
        ),
      ]);

      const { interactive, projection, runner } =
        evaluateAcrossAllThreePipelines({ state, grid, optionalRules: [] });

      expect(interactive).toMatchObject({
        permitted: true,
        isIndirect: true,
        basis: 'narc',
        spotterId: null,
        toHitPenalty: 1,
      });
      expect(projection).toMatchObject({
        available: true,
        basis: 'narc',
        spotterId: null,
        toHitPenalty: 1,
        interveningTerrainEffects: [],
      });
      expect(runner.permitted).toBe(true);
      expect(runner.indirectFireResolution).toMatchObject({
        basis: 'narc',
        spotterId: null,
      });
      expect(runner.losResult).toBe(runner.directLosResult);
    });

    it('recognizes canonical homing iNarcPods (and rejects non-homing ecm pods) across all three pipelines', () => {
      const grid = makeBlockedHillGrid();
      const homingState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          't1',
          GameSide.Opponent,
          { q: 4, r: 0 },
          {
            iNarcPods: [{ teamId: GameSide.Player, podType: 'homing' }],
          },
        ),
      ]);

      const homing = evaluateAcrossAllThreePipelines({
        state: homingState,
        grid,
        optionalRules: [],
      });
      expect(homing.interactive).toMatchObject({
        permitted: true,
        basis: 'inarc',
        spotterId: null,
      });
      expect(homing.projection).toMatchObject({
        available: true,
        basis: 'inarc',
        spotterId: null,
      });
      expect(homing.runner.permitted).toBe(true);

      const ecmOnlyPodState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          't1',
          GameSide.Opponent,
          { q: 4, r: 0 },
          {
            iNarcPods: [{ teamId: GameSide.Player, podType: 'ecm' }],
          },
        ),
      ]);

      const ecmOnly = evaluateAcrossAllThreePipelines({
        state: ecmOnlyPodState,
        grid,
        optionalRules: [],
      });
      expect(ecmOnly.interactive.permitted).toBe(false);
      expect(ecmOnly.projection).toBeUndefined();
      expect(ecmOnly.runner.permitted).toBe(false);
    });

    it('preserves explicit semiGuidedEquipment, rosterUnits, and direct pure-helper offMap/airborne gates', () => {
      const grid = makeBlockedHillGrid();
      const taggedState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          't1',
          GameSide.Opponent,
          { q: 4, r: 0 },
          {
            tagDesignated: true,
          },
        ),
      ]);

      // Explicit semiGuidedEquipment enables semi-guided TAG across all three pipelines.
      const interactiveSg = computeIndirectFireContext({
        attackerId: 'a1',
        weaponId: 'lrm-15',
        targetHex: { q: 4, r: 0 },
        gameState: taggedState,
        grid,
        targetEntityId: 't1',
        optionalRules: [],
        semiGuidedEquipment: { isSemiGuided: true },
      });
      const projectionSg = deriveIndirectFireProjection({
        attacker: makeAttackerToken(taggedState.units.a1!),
        combatState: taggedState,
        targetHex: { q: 4, r: 0 },
        targetUnitId: 't1',
        indirectWeapons: [{ id: 'lrm-15', name: 'LRM 15' }],
        directLosBlocked: true,
        grid,
        optionalRules: [],
        semiGuidedEquipment: { isSemiGuided: true },
      });
      const runnerEvents: IGameEvent[] = [];
      const runnerSg = validateLineOfSightForAttack({
        currentState: taggedState,
        events: runnerEvents,
        gameId: taggedState.gameId,
        grid,
        unitId: 'a1',
        targetId: 't1',
        weaponId: 'lrm-15',
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 4, r: 0 },
        optionalRules: [],
        semiGuidedEquipment: { isSemiGuided: true },
      });
      expect(interactiveSg).toMatchObject({
        permitted: true,
        isIndirect: true,
        basis: 'semi-guided-tag',
        toHitPenalty: 0,
      });
      expect(projectionSg).toMatchObject({
        available: true,
        basis: 'semi-guided-tag',
        toHitPenalty: 0,
      });
      expect(runnerSg.permitted).toBe(true);
      expect(runnerSg.indirectFireResolution).toMatchObject({
        basis: 'semi-guided-tag',
        toHitPenalty: 0,
      });

      // ECM-nullified TAG reports blocked reason when explicit semiGuidedEquipment is set.
      const ecmTaggedState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          't1',
          GameSide.Opponent,
          { q: 4, r: 0 },
          {
            tagDesignated: true,
            ecmSuites: [{ type: 'guardian', sourceEquipmentId: 'ecm' }],
          },
        ),
      ]);
      expect(
        deriveIndirectFireUnavailableReason({
          combatState: ecmTaggedState,
          targetUnitId: 't1',
          indirectWeapons: [{ id: 'lrm-15', name: 'LRM 15' }],
          attackerUnitId: 'a1',
          semiGuidedEquipment: { isSemiGuided: true },
        }),
      ).toBe(ECM_NULLIFIED_TAG_INDIRECT_FIRE_BLOCKED_REASON);

      // Explicit rosterUnits projects grounded DropShip when unit.unitType is omitted on state.
      const rawGrid = makeGrid();
      const rosterDsState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit('ds-roster', GameSide.Opponent, { q: 1, r: 0 }),
        makeUnit('s1', GameSide.Player, { q: 2, r: -1 }),
        makeUnit('t1', GameSide.Opponent, { q: 2, r: 0 }),
      ]);
      const rosterRes = computeIndirectFireContext({
        attackerId: 'a1',
        weaponId: 'lrm-15',
        targetHex: { q: 2, r: 0 },
        gameState: rosterDsState,
        grid: rawGrid,
        targetEntityId: 't1',
        optionalRules: [],
        rosterUnits: [{ id: 'ds-roster', unitType: UnitType.DROPSHIP }],
      });
      expect(rosterRes).toMatchObject({
        permitted: true,
        isIndirect: true,
        spotterId: 's1',
      });

      // Airborne VTOL (Tank subclass, not Aero) can still spot when crew is not stunned.
      const vtolState = makeGameState([
        makeUnit('a1', GameSide.Player, { q: 0, r: 0 }),
        makeUnit(
          'vtol-1',
          GameSide.Player,
          { q: 4, r: -1 },
          {
            unitType: UnitType.VTOL,
            isAirborne: true,
            combatState: {
              ...makeVehicleCombatState('vtol-1'),
              state: {
                ...makeVehicleCombatState('vtol-1').state,
                motionType: GroundMotionType.VTOL,
                altitude: 2,
              },
            },
          },
        ),
        makeUnit('t1', GameSide.Opponent, { q: 4, r: 0 }),
      ]);
      const vtolRes = evaluateAcrossAllThreePipelines({
        state: vtolState,
        grid,
        optionalRules: [],
      });
      expect(vtolRes.interactive).toMatchObject({
        permitted: true,
        spotterId: 'vtol-1',
      });
      expect(vtolRes.projection).toMatchObject({
        available: true,
        spotterId: 'vtol-1',
      });
      expect(vtolRes.runner.permitted).toBe(true);

      // Direct pure-helper checks for isOffMap, attackerOffMap, targetOffMap, targetAirborne.
      const offMapCandidate = {
        entityId: 's-off',
        teamId: 'team-A',
        position: { q: 4, r: -1 },
        movementType: MovementType.Stationary,
        isOperational: true,
        isOffMap: true,
      };
      expect(isEligibleSpotter(offMapCandidate, 'a1', 'team-A')).toBe(false);
      expect(
        spotterHasLOS(offMapCandidate, { q: 4, r: 0 }, rawGrid).hasLOS,
      ).toBe(false);
      expect(
        resolveIndirectFire({
          attackerEntityId: 'a1',
          attackerTeamId: 'team-A',
          attackerPosition: { q: 0, r: 0 },
          targetPosition: { q: 4, r: 0 },
          weaponId: 'lrm-15',
          attackerHasLOS: true,
          attackerOffMap: true,
          spotterCandidates: [],
          grid: rawGrid,
        }).permitted,
      ).toBe(false);
      expect(
        resolveIndirectFireWithSemiGuided(
          {
            attackerEntityId: 'a1',
            attackerTeamId: 'team-A',
            attackerPosition: { q: 0, r: 0 },
            targetPosition: { q: 4, r: 0 },
            weaponId: 'semi-guided-lrm-15',
            attackerHasLOS: false,
            targetOffMap: true,
            spotterCandidates: [],
            grid,
          },
          {
            weaponId: 'semi-guided-lrm-15',
            equipment: { isSemiGuided: true },
            targetStatus: { tagDesignated: true },
          },
        ).permitted,
      ).toBe(false);
      expect(
        resolveIndirectFireWithSemiGuided(
          {
            attackerEntityId: 'a1',
            attackerTeamId: 'team-A',
            attackerPosition: { q: 0, r: 0 },
            targetPosition: { q: 4, r: 0 },
            weaponId: 'semi-guided-lrm-15',
            attackerHasLOS: false,
            targetAirborne: true,
            spotterCandidates: [],
            grid,
          },
          {
            weaponId: 'semi-guided-lrm-15',
            equipment: { isSemiGuided: true },
            targetStatus: { tagDesignated: true },
          },
        ),
      ).toMatchObject({
        permitted: false,
        reason: INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION,
      });
    });
  });
});
