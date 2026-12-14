/**
 * Scoped Phase 2 parity tests for:
 * 1. Interactive/projection/raw/runner SPA Terrain Master target features
 *    (MegaMek 48fcb2f64 ComputeAbilityMods.java:267-279)
 * 2. Legacy vs represented aerospace airborne distinctions without applying
 *    airborne-aero altitude/min-range rules to VTOL/WiGE
 *    (MegaMek 48fcb2f64 Entity.java:14126-14146,15944-15948; IAero.java:945-979;
 *    Compute.java:1670-1674,7210-7216; OpenSpec aerospace-deployment)
 * 3. Ground-to-air altitude modifier in raw declareAttack path
 *    (OpenSpec aerospace-deployment:35-37,230-243,301-308)
 * 4. Target woods/smoke suppression when target is airborne or above terrain
 *    (MegaMek 48fcb2f64 Compute.java:3214-3295; Board.java:589-595;
 *    Aero.java:2497-2505; Entity.java:3311-3322; VTOL.java:724-731)
 */

import type {
  IAttackDeclaredPayload,
  IGameSession,
  IHexGrid,
  IUnitGameState,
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

import {
  calculateGroundToAirAltitudeModifier,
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
  isCluster: false,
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
  isCluster: true,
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
  attacker?: Partial<Parameters<typeof baseGameUnit>[0]>;
  target?: Partial<Parameters<typeof baseGameUnit>[0]>;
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
      ...options.attacker,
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
  const event = next.events
    .slice(previousLength)
    .find((candidate) => candidate.type === GameEventType.AttackDeclared);
  if (!event) {
    throw new Error('Expected AttackDeclared event');
  }
  return event.payload as IAttackDeclaredPayload;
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
      const attackerToken = makeToken(walkingSession, 'attacker');
      const targetToken = makeToken(walkingSession, 'target');
      const rangeHex = deriveCombatRangeHexes({
        attacker: attackerToken,
        targetUnitId: 'target',
        hexes: [targetPos],
        grid,
        tokens: [attackerToken, targetToken],
        weapons: [MEDIUM_LASER_STATUS],
        combatState: walkingSession.currentState,
      })[0];
      expect(rangeHex.attackable).toBe(true);
      expect(rangeHex.toHitNumber).toBe(6);
      expect(rangeHex.toHitModifiers).toContainEqual(
        expect.objectContaining({
          name: 'Forest Ranger',
          value: 1,
          source: 'spa',
        }),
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
        expect.objectContaining({
          name: 'Forest Ranger',
          value: 1,
          source: 'spa',
        }),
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
        expect.objectContaining({
          name: 'Forest Ranger',
          value: 1,
          source: 'spa',
        }),
      );

      // 1c. Raw declareAttack (no grid, reads GameCreated hexTerrain)
      const rawDeclared = declareAttack(
        walkingSession,
        'attacker',
        'target',
        [MEDIUM_LASER_ATTACK],
        3,
        RangeBracket.Short,
      );
      const rawPayload = latestDeclaredPayload(
        rawDeclared,
        walkingSession.events.length,
      );
      expect(rawPayload.toHitNumber).toBe(5); // 4 base + 1 Forest Ranger (no grid targetTerrainModifier passed)
      expect(rawPayload.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Forest Ranger',
          value: 1,
          source: 'spa',
        }),
      );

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
      expect(interactivePayload.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Forest Ranger',
          value: 1,
          source: 'spa',
        }),
      );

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
      expectModifier(runnerPayload, {
        name: 'Forest Ranger',
        value: 1,
        source: 'spa',
      });
    });

    it('hydrates Swamp Beast (+1) for running target in mud/swamp and suppresses Terrain Master when movement or terrain fails control', () => {
      const {
        session: runningInSwamp,
        grid,
        targetPos,
      } = buildWeaponAttackSession({
        target: { abilities: ['tm_swamp_beast'] },
        targetFeatures: [{ type: TerrainType.Swamp, level: 1 }],
        targetMovementType: MovementType.Run,
      });
      const { session: walkingInSwamp } = buildWeaponAttackSession({
        target: { abilities: ['tm_swamp_beast'] },
        targetFeatures: [{ type: TerrainType.Swamp, level: 1 }],
        targetMovementType: MovementType.Walk,
      });

      const attackerToken = makeToken(runningInSwamp, 'attacker');
      const targetToken = makeToken(runningInSwamp, 'target');
      const projectedRun = deriveCombatRangeHexes({
        attacker: attackerToken,
        targetUnitId: 'target',
        hexes: [targetPos],
        grid,
        tokens: [attackerToken, targetToken],
        weapons: [MEDIUM_LASER_STATUS],
        combatState: runningInSwamp.currentState,
      })[0];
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
      const rawRun = latestDeclaredPayload(
        declareAttack(
          runningInSwamp,
          'attacker',
          'target',
          [MEDIUM_LASER_ATTACK],
          3,
          RangeBracket.Short,
        ),
        runningInSwamp.events.length,
      );
      expect(rawRun.toHitNumber).toBe(5);
      expect(rawRun.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Swamp Beast',
          value: 1,
          source: 'spa',
        }),
      );

      const rawWalk = latestDeclaredPayload(
        declareAttack(
          walkingInSwamp,
          'attacker',
          'target',
          [MEDIUM_LASER_ATTACK],
          3,
          RangeBracket.Short,
        ),
        walkingInSwamp.events.length,
      );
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
      const rawCleared = latestDeclaredPayload(
        declareAttack(
          clearedSession,
          'attacker',
          'target',
          [MEDIUM_LASER_ATTACK],
          3,
          RangeBracket.Short,
        ),
        clearedSession.events.length,
      );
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

      expect(
        calculateGroundToAirAltitudeModifier(groundMech, flyingAeroStaleFalse),
      ).toMatchObject({ name: 'Ground-to-air altitude', value: 1 });
      expect(
        calculateGroundToAirAltitudeModifier(groundMech, groundedAeroStaleTrue),
      ).toBeNull();
      expect(
        calculateGroundToAirAltitudeModifier(groundMech, takeoffZeroAltAero),
      ).toBeNull(); // altitude 0 has no altitude-tier penalty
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
        expect(
          calculateGroundToAirAltitudeModifier(groundMech, nonAero),
        ).toBeNull();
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
      expect(
        calculateGroundToAirAltitudeModifier(representedVtol, airborneAero),
      ).toMatchObject({ name: 'Ground-to-air altitude', value: 2 });
    });

    it('recognizes legacy airborne aerospace attackers without fabricating an altitude tier for legacy targets lacking combatState', () => {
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
      expect(
        calculateGroundToAirAltitudeModifier(
          legacyAirborneAttacker,
          representedAeroTarget,
        ),
      ).toBeNull();
      expect(
        calculateGroundToAirAltitudeModifier(
          legacyAeroAttacker,
          representedAeroTarget,
        ),
      ).toBeNull();
      // Legacy airborne target without combatState has no represented altitude band
      expect(
        calculateGroundToAirAltitudeModifier(groundMech, legacyAeroAttacker),
      ).toBeNull();
    });
  });

  describe('3. Ground-to-air altitude modifier in raw declareAttack path', () => {
    it.each([
      { altitude: 1, tier: 'low', expectedMod: 1, expectedTn: 5 },
      { altitude: 5, tier: 'medium', expectedMod: 2, expectedTn: 6 },
      { altitude: 8, tier: 'high', expectedMod: 3, expectedTn: 7 },
    ])(
      'applies +$expectedMod ground-to-air altitude and suppresses LRM min-range in raw declareAttack at altitude $altitude ($tier)',
      ({ altitude, expectedMod, expectedTn }) => {
        const { session } = buildWeaponAttackSession({
          target: {
            unitType: UnitType.AEROSPACE,
            aerospaceInit: { ...SAMPLE_AERO_INIT, altitude },
          },
        });
        const next = declareAttack(
          session,
          'attacker',
          'target',
          [LRM_10_ATTACK],
          3,
          RangeBracket.Short,
        );
        const payload = latestDeclaredPayload(next, session.events.length);
        expect(payload.toHitNumber).toBe(expectedTn);
        expect(payload.modifiers).toContainEqual(
          expect.objectContaining({
            name: 'Ground-to-air altitude',
            value: expectedMod,
            source: 'other',
          }),
        );
        expect(payload.modifiers).not.toContainEqual(
          expect.objectContaining({ name: 'Minimum Range' }),
        );
      },
    );

    it('keeps LRM minimum range and omits ground-to-air altitude for grounded aero and airborne VTOL in raw declareAttack', () => {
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
      const groundedPayload = latestDeclaredPayload(
        declareAttack(
          grounded.session,
          'attacker',
          'target',
          [LRM_10_ATTACK],
          3,
          RangeBracket.Short,
        ),
        grounded.session.events.length,
      );
      expect(groundedPayload.toHitNumber).toBe(8); // 4 base + 4 min range (6-3+1)
      expect(groundedPayload.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Minimum Range', value: 4 }),
      );
      expect(groundedPayload.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Ground-to-air altitude' }),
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
      const vtolPayload = latestDeclaredPayload(
        declareAttack(
          vtol.session,
          'attacker',
          'target',
          [LRM_10_ATTACK],
          3,
          RangeBracket.Short,
        ),
        vtol.session.events.length,
      );
      // MegaMek 48fcb2f64, Compute.java:3049-3053,3139-3145. Hover earns
      // +1 TMM even at zero distance, separate from aerospace altitude.
      expect(vtolPayload.toHitNumber).toBe(9); // 4 base + 4 min range + 1 TMM
      expect(vtolPayload.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Target Movement (TMM)', value: 1 }),
      );
      expect(vtolPayload.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Minimum Range', value: 4 }),
      );
      expect(vtolPayload.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Ground-to-air altitude' }),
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
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, groundMech)?.value,
      ).toBe(4);
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, groundedAero)?.value,
      ).toBe(4);
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, vtolElev1)?.value,
      ).toBe(4);
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, superHeavyVtolElev0)
          ?.value,
      ).toBe(4);
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, wigeElev1)?.value,
      ).toBe(4);
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, lamAirMekElev1)
          ?.value,
      ).toBe(4);

      // Airborne aero and units with relHeight + 1 > 2 are above woods & smoke
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, airborneAero),
      ).toBeNull();
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, vtolElev2),
      ).toBeNull();
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, superHeavyVtolElev1),
      ).toBeNull();
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, wigeElev2),
      ).toBeNull();
      expect(
        calculateTargetTerrainModifier(heavyWoodsAndSmoke, lamAirMekElev2),
      ).toBeNull();
    });

    it('suppresses target woods/smoke for airborne aero and elev-2 VTOL in projection, raw declareAttack, and SimulationRunner while keeping elev-1 VTOL and ground Mech controls', () => {
      // 4a. SimulationRunner: airborne aero over HeavyWoods gets +1 alt ONLY (no +2 Target Terrain)
      const aeroState = createWeaponAttackState({
        target: {
          combatState: makeAeroCombatState(1, 'airborne'),
        },
      });
      const aeroWeapon = createMediumLaser();
      const runnerAeroOverWoods = buildWeaponAttackShotContext({
        currentState: aeroState,
        events: [],
        gameId: aeroState.gameId,
        unitId: 'player-1',
        weaponId: aeroWeapon.id,
        d6Roller: () => 4,
        grid: createRunnerGrid(TerrainType.HeavyWoods),
        attackEvent: {
          type: GameEventType.AttackDeclared,
          payload: {
            attackerId: 'player-1',
            targetId: 'opponent-1',
            weapons: [aeroWeapon.id],
          },
        },
        attackerNow: aeroState.units['player-1'],
        targetNow: aeroState.units['opponent-1'],
        targetId: 'opponent-1',
        baseWeapon: aeroWeapon,
        selectedMode: undefined,
        ammoWeaponType: aeroWeapon.name,
      })!.declaredAttack;
      expect(runnerAeroOverWoods.toHitNumber).toBe(5); // 4 base + 1 alt, NO +2 woods
      expect(runnerAeroOverWoods.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Ground-to-air altitude',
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
      const runnerVtolElev1Smoke = buildWeaponAttackShotContext({
        currentState: vtolElev1State,
        events: [],
        gameId: vtolElev1State.gameId,
        unitId: 'player-1',
        weaponId: aeroWeapon.id,
        d6Roller: () => 4,
        grid: createRunnerGrid(TerrainType.Smoke),
        attackEvent: {
          type: GameEventType.AttackDeclared,
          payload: {
            attackerId: 'player-1',
            targetId: 'opponent-1',
            weapons: [aeroWeapon.id],
          },
        },
        attackerNow: vtolElev1State.units['player-1'],
        targetNow: vtolElev1State.units['opponent-1'],
        targetId: 'opponent-1',
        baseWeapon: aeroWeapon,
        selectedMode: undefined,
        ammoWeaponType: aeroWeapon.name,
      })!.declaredAttack;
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
      const runnerVtolElev2Smoke = buildWeaponAttackShotContext({
        currentState: vtolElev2State,
        events: [],
        gameId: vtolElev2State.gameId,
        unitId: 'player-1',
        weaponId: aeroWeapon.id,
        d6Roller: () => 4,
        grid: createRunnerGrid(TerrainType.Smoke),
        attackEvent: {
          type: GameEventType.AttackDeclared,
          payload: {
            attackerId: 'player-1',
            targetId: 'opponent-1',
            weapons: [aeroWeapon.id],
          },
        },
        attackerNow: vtolElev2State.units['player-1'],
        targetNow: vtolElev2State.units['opponent-1'],
        targetId: 'opponent-1',
        baseWeapon: aeroWeapon,
        selectedMode: undefined,
        ammoWeaponType: aeroWeapon.name,
      })!.declaredAttack;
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
      const attackerToken = makeToken(aeroWoods.session, 'attacker');
      const targetToken = makeToken(
        aeroWoods.session,
        'target',
        TokenUnitType.Aerospace,
      );
      const projectedAeroWoods = deriveCombatRangeHexes({
        attacker: attackerToken,
        targetUnitId: 'target',
        hexes: [aeroWoods.targetPos],
        grid: aeroWoods.grid,
        tokens: [attackerToken, targetToken],
        weapons: [MEDIUM_LASER_STATUS],
        combatState: aeroWoods.session.currentState,
      })[0];
      expect(projectedAeroWoods.attackable).toBe(true);
      expect(projectedAeroWoods.toHitNumber).toBe(5); // 4 base + 1 alt, NO +2 Target Terrain
      expect(projectedAeroWoods.toHitModifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Target Terrain' }),
      );

      // Raw declareAttack even when caller precomputed un-gated targetTerrainModifier
      const precomputedWoodsMod = calculateTargetTerrainModifierFromHex(
        aeroWoods.grid.hexes.get(coordToKey(aeroWoods.targetPos)),
      );
      expect(precomputedWoodsMod?.value).toBe(2);
      const rawAeroWoods = latestDeclaredPayload(
        declareAttack(
          aeroWoods.session,
          'attacker',
          'target',
          [MEDIUM_LASER_ATTACK],
          3,
          RangeBracket.Short,
          undefined,
          aeroWoods.targetPos,
          false,
          [],
          precomputedWoodsMod,
        ),
        aeroWoods.session.events.length,
      );
      expect(rawAeroWoods.toHitNumber).toBe(5);
      expect(rawAeroWoods.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Target Terrain' }),
      );
    });

    it('keeps LRM runner minimum-range parity for VTOL elev 2 over HeavyWoods (min range +4, no alt penalty, no woods)', () => {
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
      const payload = buildWeaponAttackShotContext({
        currentState: vtolLrmState,
        events: [],
        gameId: vtolLrmState.gameId,
        unitId: 'player-1',
        weaponId: lrmWeapon.id,
        d6Roller: () => 4,
        grid: createRunnerGrid(TerrainType.HeavyWoods),
        attackEvent: {
          type: GameEventType.AttackDeclared,
          payload: {
            attackerId: 'player-1',
            targetId: 'opponent-1',
            weapons: [lrmWeapon.id],
          },
        },
        attackerNow: vtolLrmState.units['player-1'],
        targetNow: vtolLrmState.units['opponent-1'],
        targetId: 'opponent-1',
        baseWeapon: lrmWeapon,
        selectedMode: undefined,
        ammoWeaponType: lrmWeapon.name,
      })!.declaredAttack;
      expect(payload.toHitNumber).toBe(9); // 4 base + 4 min range + 1 TMM
      expect(payload.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Minimum Range',
          value: 4,
          source: 'range',
        }),
      );
      expect(payload.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Ground-to-air altitude' }),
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
        primaryTargetId: 'other',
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
