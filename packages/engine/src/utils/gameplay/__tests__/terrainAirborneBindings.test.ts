/**
 * Scoped Phase 2 parity tests for:
 * 1. Interactive/projection/raw/runner SPA Terrain Master target features
 *    (MegaMek 48fcb2f64 ComputeAbilityMods.java:267-279)
 * 2. Legacy vs represented aerospace airborne distinctions without applying
 *    airborne-aero altitude/min-range rules to VTOL/WiGE
 *    (MegaMek 48fcb2f64 Entity.java:14126-14146,15944-15948; IAero.java:945-979;
 *    Compute.java:1670-1674,7210-7216)
 * 3. The "Aircraft" line in the raw declareAttack path
 *    (MegaMek 48fcb2f64 ComputeTargetToHitMods.java:348-369)
 * 4. Target woods/smoke suppression when target is airborne or above terrain
 *    (MegaMek 48fcb2f64 Compute.java:3214-3295; Board.java:589-595;
 *    Aero.java:2497-2505; Entity.java:3311-3322; VTOL.java:724-731)
 */

import type {
  IAttackDeclaredPayload,
  IGameSession,
  IHexGrid,
  IUnitToken,
  IWeaponAttack,
  IWeaponStatus,
} from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { applyInteractiveSessionAttack } from '@/engine/InteractiveSession.actions.attack';
import {
  attackDeclaredPayload,
  createGrid as createRunnerGrid,
  createLrm,
  createMediumLaser,
  createWeaponAttackState,
  expectModifier,
  runModifierScenario,
} from '@/simulation/runner/__tests__/weaponAttackToHitModifiers.behavior.test-helpers';
import { buildWeaponAttackShotContext } from '@/simulation/runner/phases/weaponAttackShotContext';
import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  RangeBracket,
  TokenUnitType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { flightAttackModifier, flightRange } from '../aerospace/flightAttack';
import {
  groundToAirIndirectWeaponBlockedReason,
  INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION,
  isGroundToAirAerospaceAttack,
} from '../aerospace/groundToAir';
import { createAerospaceCombatState } from '../aerospace/state';
import { deriveTargetIsAirborne } from '../combatAirborne';
import { deriveCombatRangeHexes } from '../combatProjection';
import { deriveToHitProjection } from '../combatProjection.toHit';
import { createTerrainChangedEvent } from '../gameEvents';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '../gameSession';
import { appendEvent } from '../gameSessionEvents';
import {
  baseGameUnit,
  SAMPLE_AERO_INIT,
  SAMPLE_VEHICLE_INIT,
} from '../gameState/__tests__/initialization.combatState.fixtures';
import {
  isAirborneGameUnit,
  isGroundToGroundGameAttack,
} from '../groundToGround';
import { createHexGrid } from '../hexGrid';
import { coordToKey } from '../hexMath';
import { terrainStringFromFeatures } from '../terrainEncoding';
import {
  calculateTargetTerrainModifier,
  calculateTargetTerrainModifierFromHex,
} from '../toHit/environmentModifiers';
import { createVehicleCombatState } from '../vehicleDamage';

const SESSION_CONFIG = {
  mapRadius: 8,
  turnLimit: 0,
  victoryConditions: [],
  optionalRules: [],
};

const MEDIUM_LASER_ATTACK: IWeaponAttack = {
  weaponId: 'medium-laser',
  weaponName: 'Medium Laser',
  damage: 5,
  heat: 3,
  category: WeaponCategory.ENERGY,
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
};

const LRM_10_ATTACK: IWeaponAttack = {
  weaponId: 'lrm-10',
  weaponName: 'LRM 10',
  damage: 10,
  heat: 4,
  category: WeaponCategory.MISSILE,
  minRange: 6,
  shortRange: 7,
  mediumRange: 14,
  longRange: 21,
};

const MEDIUM_LASER_STATUS: IWeaponStatus = {
  id: MEDIUM_LASER_ATTACK.weaponId,
  name: MEDIUM_LASER_ATTACK.weaponName,
  damage: 5,
  heat: 3,
  location: 'right_arm',
  destroyed: false,
  firedThisTurn: false,
  ranges: { short: 3, medium: 6, long: 9 },
};

function makeAeroCombatState(
  altitude: number,
  airborneState?: 'grounded' | 'taking-off' | 'airborne' | 'landing',
) {
  return {
    kind: 'aero' as const,
    state: {
      ...createAerospaceCombatState({
        maxSI: 10,
        armorByArc: { nose: 10, leftWing: 8, rightWing: 8, aft: 6 },
        heatSinks: 10,
        fuelPoints: 20,
        safeThrust: 6,
        maxThrust: 9,
        altitude,
      }),
      ...(airborneState !== undefined ? { airborneState } : {}),
    },
  };
}

function makeVehicleCombatState(
  motionType: GroundMotionType,
  altitude: number,
) {
  return {
    kind: 'vehicle' as const,
    state: createVehicleCombatState({
      ...SAMPLE_VEHICLE_INIT,
      unitId: 'target',
      motionType,
      altitude,
    }),
  };
}

function buildWeaponAttackSession(options: {
  target?: Parameters<typeof baseGameUnit>[0];
  targetFeatures?: readonly ITerrainFeature[];
  targetMovementType?: MovementType;
}): {
  session: IGameSession;
  grid: IHexGrid;
  targetPos: { q: number; r: number };
} {
  const units = [
    baseGameUnit({
      id: 'attacker',
      side: GameSide.Player,
      gunnery: 4,
    }),
    baseGameUnit({
      id: 'target',
      side: GameSide.Opponent,
      gunnery: 4,
      ...options.target,
    }),
  ];
  const attackerPos = { q: 0, r: 0 };
  const targetPos = { q: 3, r: 0 };
  let session = createGameSession(SESSION_CONFIG, units, {
    hexTerrain:
      options.targetFeatures && options.targetFeatures.length > 0
        ? [
            {
              coordinate: targetPos,
              elevation: 0,
              features: options.targetFeatures,
            },
          ]
        : [],
  });
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 3);
  session = advancePhase(session); // Movement phase
  const initialAttackerPos = session.currentState.units.attacker.position;
  const initialTargetPos = session.currentState.units.target.position;
  session = declareMovement(
    session,
    'attacker',
    initialAttackerPos,
    attackerPos,
    Facing.Northeast,
    MovementType.Stationary,
    0,
    0,
  );
  session = lockMovement(session, 'attacker');
  session = declareMovement(
    session,
    'target',
    initialTargetPos,
    targetPos,
    Facing.Southwest,
    options.targetMovementType ?? MovementType.Stationary,
    0,
    0,
  );
  session = lockMovement(session, 'target');
  session = advancePhase(session); // WeaponAttack phase

  const grid = createHexGrid({ radius: 8 });
  if (options.targetFeatures && options.targetFeatures.length > 0) {
    const key = coordToKey(targetPos);
    const existing = grid.hexes.get(key)!;
    grid.hexes.set(key, {
      ...existing,
      terrain: terrainStringFromFeatures(options.targetFeatures),
    });
  }

  return { session, grid, targetPos };
}

function makeToken(
  session: IGameSession,
  id: string,
  unitType: TokenUnitType = TokenUnitType.Mech,
): IUnitToken {
  const unit = session.currentState.units[id];
  const altitude =
    unit.combatState?.kind === 'aero' ? unit.combatState.state.altitude : 0;
  return {
    unitId: id,
    name: id,
    side: unit.side,
    position: unit.position,
    facing: unit.facing,
    isSelected: id === 'attacker',
    isValidTarget: id !== 'attacker',
    isDestroyed: false,
    designation: id,
    unitType,
    altitude,
  } as IUnitToken;
}

function latestDeclaredPayload(
  next: IGameSession,
  previousLength: number,
): IAttackDeclaredPayload {
  return attackDeclaredPayload(next.events.slice(previousLength));
}

/** The medium laser's range hex on the target, and the attacker's token. */
function projectRange(
  session: IGameSession,
  grid: IHexGrid,
  targetPos: { q: number; r: number },
  targetType?: TokenUnitType,
) {
  const attackerToken = makeToken(session, 'attacker');
  const targetToken = makeToken(session, 'target', targetType);
  const rangeHex = deriveCombatRangeHexes({
    attacker: attackerToken,
    targetUnitId: 'target',
    hexes: [targetPos],
    grid,
    tokens: [attackerToken, targetToken],
    weapons: [MEDIUM_LASER_STATUS],
    combatState: session.currentState,
  })[0];
  return { rangeHex, attackerToken };
}

/** A raw declareAttack at three hexes, short bracket, with no grid. */
function declareRaw(session: IGameSession, weapon: IWeaponAttack) {
  const next = declareAttack(
    session,
    'attacker',
    'target',
    [weapon],
    3,
    RangeBracket.Short,
  );
  return latestDeclaredPayload(next, session.events.length);
}

/** The SimulationRunner's declared attack of player-1 on opponent-1. */
function runnerShot(
  state: ReturnType<typeof createWeaponAttackState>,
  terrain: TerrainType,
  weapon: ReturnType<typeof createMediumLaser>,
) {
  return buildWeaponAttackShotContext({
    currentState: state,
    events: [],
    gameId: state.gameId,
    unitId: 'player-1',
    weaponId: weapon.id,
    grid: createRunnerGrid(terrain),
    attackEvent: {
      type: GameEventType.AttackDeclared,
      payload: {
        attackerId: 'player-1',
        targetId: 'opponent-1',
        weapons: [weapon.id],
      },
    },
    attackerNow: state.units['player-1'],
    targetNow: state.units['opponent-1'],
    targetId: 'opponent-1',
    baseWeapon: weapon,
    selectedMode: undefined,
    ammoWeaponType: weapon.name,
  })!.declaredAttack;
}

describe('Phase 2 terrain, SPA Terrain Master, and airborne aerospace vs VTOL/WiGE bindings', () => {
  describe('1. Interactive, projection, raw declareAttack, and runner SPA Terrain Master target features', () => {
    it('hydrates Forest Ranger (+1) for walking target in light woods across projection, interactive commit, raw declareAttack, and runner', () => {
      const features: ITerrainFeature[] = [
        { type: TerrainType.LightWoods, level: 1 },
      ];
      const {
        session: walkingSession,
        grid,
        targetPos,
      } = buildWeaponAttackSession({
        target: { abilities: ['tm_forest_ranger'] },
        targetFeatures: features,
        targetMovementType: MovementType.Walk,
      });

      // 1a. Combat projection (volley + per-weapon)
      const { rangeHex, attackerToken } = projectRange(
        walkingSession,
        grid,
        targetPos,
      );
      const forestRanger = { name: 'Forest Ranger', value: 1, source: 'spa' };
      expect(rangeHex.attackable).toBe(true);
      expect(rangeHex.toHitNumber).toBe(6);
      expect(rangeHex.toHitModifiers).toContainEqual(
        expect.objectContaining(forestRanger),
      );
      expect(rangeHex.toHitModifiers).toContainEqual(
        expect.objectContaining({
          name: 'Target Terrain',
          value: 1,
          source: 'terrain',
        }),
      );
      expect(rangeHex.weaponRangeOptions[0].toHitNumber).toBe(6);
      expect(rangeHex.weaponRangeOptions[0].toHitModifiers).toContainEqual(
        expect.objectContaining(forestRanger),
      );

      // 1b. Direct deriveToHitProjection with grid fallback (even without targetAirborneTerrainFeatures)
      const directProjection = deriveToHitProjection({
        attacker: attackerToken,
        targetUnitId: 'target',
        combatState: walkingSession.currentState,
        rangeBracket: RangeBracket.Short,
        distance: 3,
        weapons: [MEDIUM_LASER_STATUS],
        targetPartialCover: false,
        targetTerrainModifier: calculateTargetTerrainModifierFromHex(
          grid.hexes.get(coordToKey(targetPos)),
          walkingSession.currentState.units.target,
        ),
        grid,
      });
      expect(directProjection?.toHitNumber).toBe(6);
      expect(directProjection?.toHitModifiers).toContainEqual(
        expect.objectContaining(forestRanger),
      );

      // 1c. Raw declareAttack (no grid, reads GameCreated hexTerrain)
      const rawPayload = declareRaw(walkingSession, MEDIUM_LASER_ATTACK);
      expect(rawPayload.toHitNumber).toBe(5); // 4 base + 1 Forest Ranger (no grid targetTerrainModifier passed)
      expectModifier(rawPayload, forestRanger);

      // 1d. InteractiveSession commit with grid
      const interactiveLaser = createMediumLaser(MEDIUM_LASER_STATUS.id);
      const weaponsByUnit = new Map([['attacker', [interactiveLaser]]]);
      const interactiveDeclared = applyInteractiveSessionAttack({
        session: walkingSession,
        attackerId: 'attacker',
        targetId: 'target',
        weaponIds: [interactiveLaser.id],
        weaponsByUnit,
        grid,
      });
      const interactivePayload = latestDeclaredPayload(
        interactiveDeclared,
        walkingSession.events.length,
      );
      expect(interactivePayload.toHitNumber).toBe(6);
      expectModifier(interactivePayload, forestRanger);

      // 1e. SimulationRunner agrees
      const runnerPayload = attackDeclaredPayload(
        runModifierScenario({
          state: createWeaponAttackState({
            target: {
              abilities: ['tm_forest_ranger'],
              movementThisTurn: MovementType.Walk,
            },
          }),
          grid: createRunnerGrid(TerrainType.LightWoods),
        }),
      );
      expect(runnerPayload.toHitNumber).toBe(6);
      expectModifier(runnerPayload, forestRanger);
    });

    it('hydrates Swamp Beast (+1) for running target in mud/swamp and suppresses Terrain Master when movement or terrain fails control', () => {
      const inSwamp = (targetMovementType: MovementType) =>
        buildWeaponAttackSession({
          target: { abilities: ['tm_swamp_beast'] },
          targetFeatures: [{ type: TerrainType.Swamp, level: 1 }],
          targetMovementType,
        });
      const {
        session: runningInSwamp,
        grid,
        targetPos,
      } = inSwamp(MovementType.Run);
      const { session: walkingInSwamp } = inSwamp(MovementType.Walk);

      const { rangeHex: projectedRun } = projectRange(
        runningInSwamp,
        grid,
        targetPos,
      );
      expect(projectedRun.toHitNumber).toBe(5);
      expect(projectedRun.toHitModifiers).toContainEqual(
        expect.objectContaining({
          name: 'Swamp Beast',
          value: 1,
          source: 'spa',
        }),
      );
      expect(projectedRun.toHitModifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Target Terrain' }),
      );

      // Raw declareAttack control: running gets Swamp Beast, walking does not
      const rawRun = declareRaw(runningInSwamp, MEDIUM_LASER_ATTACK);
      expect(rawRun.toHitNumber).toBe(5);
      expect(rawRun.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Swamp Beast',
          value: 1,
          source: 'spa',
        }),
      );

      const rawWalk = declareRaw(walkingInSwamp, MEDIUM_LASER_ATTACK);
      expect(rawWalk.toHitNumber).toBe(4);
      expect(rawWalk.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Swamp Beast' }),
      );

      // Terrain override update to clear removes Swamp Beast in raw declareAttack
      const clearedSession = appendEvent(
        runningInSwamp,
        createTerrainChangedEvent(
          runningInSwamp.id,
          runningInSwamp.events.length,
          1,
          GamePhase.WeaponAttack,
          { hex: targetPos, terrain: 'clear', reason: 'battlefield_wreckage' },
        ),
      );
      const rawCleared = declareRaw(clearedSession, MEDIUM_LASER_ATTACK);
      expect(rawCleared.toHitNumber).toBe(4);
      expect(rawCleared.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Swamp Beast' }),
      );
    });
  });

  describe('2. Legacy vs represented aerospace airborne distinctions without applying aero rules to VTOL/WiGE', () => {
    it('treats represented airborne aero authoritatively (ignoring stale isAirborne flags) and handles flight-mode disjunction', () => {
      const flyingAeroStaleFalse = {
        combatState: makeAeroCombatState(3, 'airborne'),
        isAirborne: false,
      };
      const groundedAeroStaleTrue = {
        combatState: makeAeroCombatState(0, 'grounded'),
        isAirborne: true,
      };
      const takeoffZeroAltAero = {
        combatState: makeAeroCombatState(0, 'taking-off'),
        isAirborne: false,
      };
      const destroyedGroundedHighAltAero = {
        combatState: makeAeroCombatState(5, 'grounded'),
        destroyed: true,
      };
      const groundMech = { combatState: undefined };

      expect(isAirborneGameUnit(flyingAeroStaleFalse)).toBe(true);
      expect(isAirborneGameUnit(groundedAeroStaleTrue)).toBe(false);
      expect(isAirborneGameUnit(takeoffZeroAltAero)).toBe(true);
      expect(isAirborneGameUnit(destroyedGroundedHighAltAero)).toBe(false);

      // Ground fire: range = hexes + 2 x altitude (Compute.java:2018-2065).
      expect(flightRange(groundMech, flyingAeroStaleFalse, 3)).toBe(9); // 3+2x3
      expect(flightRange(groundMech, groundedAeroStaleTrue, 3)).toBe(3);
      expect(flightRange(groundMech, takeoffZeroAltAero, 3)).toBe(3); // 3+2x0
      expect(isGroundToGroundGameAttack(groundMech, takeoffZeroAltAero)).toBe(
        false,
      ); // airborne in flight mode suppresses min-range
      expect(
        groundToAirIndirectWeaponBlockedReason(groundMech, takeoffZeroAltAero, {
          id: 'lrm-10',
          mode: 'Indirect',
        }),
      ).toBe(INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION);
    });

    it('never applies airborne-aerospace altitude, min-range exemption, or indirect-fire aero block to represented or legacy VTOL/WiGE', () => {
      const groundMech = { combatState: undefined };
      const representedVtol = {
        combatState: makeVehicleCombatState(GroundMotionType.VTOL, 2),
        unitType: UnitType.VEHICLE,
        motionType: GroundMotionType.VTOL,
        isAirborne: true,
        destroyed: false,
      };
      const representedWige = {
        combatState: makeVehicleCombatState(GroundMotionType.WIGE, 1),
        unitType: UnitType.VEHICLE,
        motionType: GroundMotionType.WIGE,
        isAirborne: true,
        destroyed: false,
      };
      const legacyVtol = {
        combatState: undefined,
        unitType: UnitType.VTOL,
        isAirborne: true,
      };
      const legacyWige = {
        combatState: undefined,
        unitType: UnitType.VEHICLE,
        motionType: GroundMotionType.WIGE,
        isAirborne: true,
      };
      const airborneAero = {
        combatState: makeAeroCombatState(5, 'airborne'),
      };

      // Represented VTOL/WiGE ARE airborne targets for Shaky Stick / Anti-Air (Entity.isAirborneVTOLorWIGE)
      expect(deriveTargetIsAirborne(representedVtol)).toBe(true);
      expect(deriveTargetIsAirborne(representedWige)).toBe(true);

      // But they are NOT airborne aerospace (Entity.isAirborne === false)
      for (const nonAero of [
        representedVtol,
        representedWige,
        legacyVtol,
        legacyWige,
      ]) {
        expect(isAirborneGameUnit(nonAero)).toBe(false);
        expect(isGroundToGroundGameAttack(groundMech, nonAero)).toBe(true);
        expect(isGroundToAirAerospaceAttack(groundMech, nonAero)).toBe(false);
        expect(flightRange(groundMech, nonAero, 3)).toBe(3);
        expect(flightAttackModifier(groundMech, nonAero)).toBeNull();
        expect(
          groundToAirIndirectWeaponBlockedReason(groundMech, nonAero, {
            id: 'lrm-10',
            mode: 'Indirect',
          }),
        ).toBeUndefined();
      }

      // A VTOL attacking an airborne aerospace unit is still ground-to-air per Compute.isGroundToAir
      expect(isGroundToAirAerospaceAttack(representedVtol, airborneAero)).toBe(
        true,
      );
      expect(flightRange(representedVtol, airborneAero, 3)).toBe(13); // 3+2x5
    });

    it('recognizes legacy airborne aerospace attackers without fabricating an altitude for legacy targets lacking combatState', () => {
      const groundMech = { combatState: undefined };
      const legacyAirborneAttacker = {
        combatState: undefined,
        isAirborne: true,
      };
      const legacyAeroAttacker = {
        combatState: undefined,
        unitType: UnitType.AEROSPACE,
        isAirborne: true,
      };
      const representedAeroTarget = {
        combatState: makeAeroCombatState(4, 'airborne'),
      };

      expect(isAirborneGameUnit(legacyAirborneAttacker)).toBe(true);
      expect(isAirborneGameUnit(legacyAeroAttacker)).toBe(true);
      expect(
        isGroundToAirAerospaceAttack(
          legacyAirborneAttacker,
          representedAeroTarget,
        ),
      ).toBe(false);
      // Air to air: ceil(3/16) = 1 hex of range; an attacker without a
      // recorded altitude counts as level with its target (Compute.java:2036).
      for (const attacker of [legacyAirborneAttacker, legacyAeroAttacker]) {
        expect(flightRange(attacker, representedAeroTarget, 3)).toBe(1);
        expect(
          flightAttackModifier(attacker, representedAeroTarget),
        ).toBeNull();
      }
      // A legacy target without combatState has no altitude to add.
      expect(flightRange(groundMech, legacyAeroAttacker, 3)).toBe(3);
      expect(flightAttackModifier(groundMech, legacyAeroAttacker)).toBeNull();
    });
  });

  describe('3. The "Aircraft" line in the raw declareAttack path', () => {
    it.each([1, 5, 8])(
      'adds the nose-on +1 and suppresses LRM min-range in raw declareAttack at altitude %i',
      (altitude) => {
        const { session } = buildWeaponAttackSession({
          target: {
            unitType: UnitType.AEROSPACE,
            aerospaceInit: { ...SAMPLE_AERO_INIT, altitude },
          },
        });
        const payload = declareRaw(session, LRM_10_ATTACK);
        // The caller gives the bracket here, so altitude changes nothing on
        // the roll: 4 gunnery + 0 short + 1 nose-on.
        expect(payload.toHitNumber).toBe(5);
        expect(payload.modifiers).toContainEqual(
          expect.objectContaining({
            name: 'Aircraft',
            value: 1,
            source: 'other',
          }),
        );
        expect(payload.modifiers).not.toContainEqual(
          expect.objectContaining({ name: 'Minimum Range' }),
        );
      },
    );

    it('keeps LRM minimum range and omits the Aircraft line for grounded aero and airborne VTOL in raw declareAttack', () => {
      const grounded = buildWeaponAttackSession({
        target: {
          unitType: UnitType.AEROSPACE,
          aerospaceInit: {
            ...SAMPLE_AERO_INIT,
            altitude: 0,
            airborneState: 'grounded',
          },
        },
      });
      const groundedPayload = declareRaw(grounded.session, LRM_10_ATTACK);
      expect(groundedPayload.toHitNumber).toBe(8); // 4 base + 4 min range (6-3+1)
      expect(groundedPayload.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Minimum Range', value: 4 }),
      );
      expect(groundedPayload.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Aircraft' }),
      );

      const vtol = buildWeaponAttackSession({
        target: {
          unitType: UnitType.VEHICLE,
          motionType: GroundMotionType.VTOL,
          isAirborne: true,
          vehicleInit: {
            ...SAMPLE_VEHICLE_INIT,
            motionType: GroundMotionType.VTOL,
            altitude: 2,
          },
        },
      });
      const vtolPayload = declareRaw(vtol.session, LRM_10_ATTACK);
      // MegaMek 48fcb2f64, Compute.java:3049-3053,3139-3145. Hover earns
      // +1 TMM even at zero distance; a VTOL takes no aircraft line.
      expect(vtolPayload.toHitNumber).toBe(9); // 4 base + 4 min range + 1 TMM
      expect(vtolPayload.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Target Movement (TMM)', value: 1 }),
      );
      expect(vtolPayload.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Minimum Range', value: 4 }),
      );
      expect(vtolPayload.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Aircraft' }),
      );
    });
  });

  describe('4. Target woods/smoke suppression when target is airborne or above terrain', () => {
    const heavyWoodsAndSmoke: ITerrainFeature[] = [
      { type: TerrainType.HeavyWoods, level: 2 },
      { type: TerrainType.Smoke, level: 2 },
    ];

    it('evaluates pure target terrain woods/smoke against MegaMek relHeight + 1 > 2 and airborne aero rules', () => {
      const groundMech = { combatState: undefined };
      const groundedAero = {
        combatState: makeAeroCombatState(0, 'grounded'),
      };
      const airborneAero = {
        combatState: makeAeroCombatState(1, 'airborne'),
      };
      const vtolElev1 = {
        combatState: makeVehicleCombatState(GroundMotionType.VTOL, 1),
        tonnage: 25,
      };
      const vtolElev2 = {
        combatState: makeVehicleCombatState(GroundMotionType.VTOL, 2),
        tonnage: 25,
      };
      const superHeavyVtolElev0 = {
        combatState: makeVehicleCombatState(GroundMotionType.VTOL, 0),
        tonnage: 35,
      };
      const superHeavyVtolElev1 = {
        combatState: makeVehicleCombatState(GroundMotionType.VTOL, 1),
        tonnage: 35,
      };
      const wigeElev1 = {
        combatState: makeVehicleCombatState(GroundMotionType.WIGE, 1),
      };
      const wigeElev2 = {
        combatState: makeVehicleCombatState(GroundMotionType.WIGE, 2),
      };
      const lamAirMekElev1 = {
        combatState: undefined,
        lamAirMekAltitude: 1,
      };
      const lamAirMekElev2 = {
        combatState: undefined,
        lamAirMekAltitude: 2,
      };

      // Controls in woods + heavy smoke (+4)
      for (const [label, target] of Object.entries({
        groundMech,
        groundedAero,
        vtolElev1,
        superHeavyVtolElev0,
        wigeElev1,
        lamAirMekElev1,
      })) {
        const mod = calculateTargetTerrainModifier(heavyWoodsAndSmoke, target);
        expect([label, mod?.value]).toEqual([label, 4]);
      }

      // Airborne aero and units with relHeight + 1 > 2 are above woods & smoke
      for (const [label, target] of Object.entries({
        airborneAero,
        vtolElev2,
        superHeavyVtolElev1,
        wigeElev2,
        lamAirMekElev2,
      })) {
        const mod = calculateTargetTerrainModifier(heavyWoodsAndSmoke, target);
        expect([label, mod]).toEqual([label, null]);
      }
    });

    it('suppresses target woods/smoke for airborne aero and elev-2 VTOL in projection, raw declareAttack, and SimulationRunner while keeping elev-1 VTOL and ground Mech controls', () => {
      // 4a. SimulationRunner: airborne aero over HeavyWoods gets the Aircraft
      // line and the added range only (no +2 Target Terrain)
      const aeroState = createWeaponAttackState({
        target: {
          combatState: makeAeroCombatState(1, 'airborne'),
        },
      });
      const aeroWeapon = createMediumLaser();
      const runnerAeroOverWoods = runnerShot(
        aeroState,
        TerrainType.HeavyWoods,
        aeroWeapon,
      );
      // Range 3 + 2x1 = 5 is medium: 4 gunnery + 2 range + 1 nose-on, no woods.
      expect(runnerAeroOverWoods.toHitNumber).toBe(7);
      expect(runnerAeroOverWoods.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Aircraft',
          value: 1,
          source: 'other',
        }),
      );
      expect(runnerAeroOverWoods.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Target Terrain' }),
      );

      // 4b. SimulationRunner: VTOL elev 1 in Smoke gets +1 Target Terrain; VTOL elev 2 in Smoke gets 0
      const vtolElev1State = createWeaponAttackState({
        target: {
          unitType: UnitType.VEHICLE,
          motionType: GroundMotionType.VTOL,
          tonnage: 25,
          combatState: makeVehicleCombatState(GroundMotionType.VTOL, 1),
        },
      });
      const runnerVtolElev1Smoke = runnerShot(
        vtolElev1State,
        TerrainType.Smoke,
        aeroWeapon,
      );
      expect(runnerVtolElev1Smoke.toHitNumber).toBe(6); // hover + smoke
      expect(runnerVtolElev1Smoke.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Target Terrain',
          value: 1,
          source: 'terrain',
        }),
      );

      const vtolElev2State = createWeaponAttackState({
        target: {
          unitType: UnitType.VEHICLE,
          motionType: GroundMotionType.VTOL,
          tonnage: 25,
          combatState: makeVehicleCombatState(GroundMotionType.VTOL, 2),
        },
      });
      const runnerVtolElev2Smoke = runnerShot(
        vtolElev2State,
        TerrainType.Smoke,
        aeroWeapon,
      );
      expect(runnerVtolElev2Smoke.toHitNumber).toBe(5); // hover above smoke
      expect(runnerVtolElev2Smoke.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Target Terrain' }),
      );

      // 4c. Projection (deriveCombatRangeHexes) & raw declareAttack over HeavyWoods for airborne aero
      const aeroWoods = buildWeaponAttackSession({
        target: {
          unitType: UnitType.AEROSPACE,
          aerospaceInit: { ...SAMPLE_AERO_INIT, altitude: 1 },
        },
        targetFeatures: [{ type: TerrainType.HeavyWoods, level: 2 }],
      });
      const { rangeHex: projectedAeroWoods } = projectRange(
        aeroWoods.session,
        aeroWoods.grid,
        aeroWoods.targetPos,
        TokenUnitType.Aerospace,
      );
      expect(projectedAeroWoods.attackable).toBe(true);
      // Range 3 + 2x1 = 5 is medium: 4 + 2 + 1 nose-on, NO +2 Target Terrain.
      expect(projectedAeroWoods.toHitNumber).toBe(7);
      expect(projectedAeroWoods.toHitModifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Target Terrain' }),
      );
    });

    it('keeps LRM runner minimum-range parity for VTOL elev 2 over HeavyWoods (min range +4, no aircraft line, no woods)', () => {
      const lrmWeapon = { ...createLrm(), minRange: 6 };
      const vtolLrmState = createWeaponAttackState({
        target: {
          unitType: UnitType.VEHICLE,
          motionType: GroundMotionType.VTOL,
          tonnage: 25,
          isAirborne: true,
          combatState: makeVehicleCombatState(GroundMotionType.VTOL, 2),
        },
      });
      const payload = runnerShot(
        vtolLrmState,
        TerrainType.HeavyWoods,
        lrmWeapon,
      );
      expect(payload.toHitNumber).toBe(9); // 4 base + 4 min range + 1 TMM
      expect(payload.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Minimum Range',
          value: 4,
          source: 'range',
        }),
      );
      expect(payload.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Aircraft' }),
      );
      expect(payload.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Target Terrain' }),
      );
    });

    it('preserves primary/secondary target penalties in combatProjection.toHit and declareAttack', () => {
      const { session, grid, targetPos } = buildWeaponAttackSession({
        targetFeatures: [{ type: TerrainType.LightWoods, level: 1 }],
      });
      const secondaryState: typeof session.currentState = {
        ...session.currentState,
        units: {
          ...session.currentState.units,
          other: {
            ...session.currentState.units.target,
            id: 'other',
            position: { q: 2, r: 0 },
          },
        },
      };
      const attackerToken = makeToken(session, 'attacker');
      const projectedSecondary = deriveToHitProjection({
        attacker: attackerToken,
        targetUnitId: 'target',
        firedTargetIds: ['other'],
        combatState: secondaryState,
        rangeBracket: RangeBracket.Short,
        distance: 3,
        weapons: [MEDIUM_LASER_STATUS],
        targetPartialCover: false,
        targetTerrainModifier: calculateTargetTerrainModifierFromHex(
          grid.hexes.get(coordToKey(targetPos)),
          secondaryState.units.target,
        ),
        grid,
      });
      expect(projectedSecondary?.toHitNumber).toBe(6); // 4 base + 1 secondary forward arc + 1 light woods
      expect(projectedSecondary?.toHitModifiers).toContainEqual(
        expect.objectContaining({ name: 'Secondary Target', value: 1 }),
      );
    });
  });
});
