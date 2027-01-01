/**
 * Derived game session state types
 */

import type { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import type {
  IBattleMission,
  MissionSide,
} from '@/types/scenario/BattleMission';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';
import type { IAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import type {
  IC3EquipmentMountState,
  IC3NetworkState,
} from '@/utils/gameplay/c3Network';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { StructureTypeByLocation } from '@/utils/gameplay/damage/structureTypes';
import type {
  IActiveProbeMount,
  IECMSuiteMount,
  ECMMode,
} from '@/utils/gameplay/electronicWarfare';
import type { IInfantryCombatState } from '@/utils/gameplay/infantry/state';
import type { IProtoMechCombatState } from '@/utils/gameplay/protomech/state';
import type { VariableRangeMode } from '@/utils/gameplay/quirkModifiers/types';

import type {
  CrewSeatStatus,
  ICrewSeatSkills,
  MechCrewType,
  PerCrewSeat,
} from '../pilot/MechCrewType';
import type { SPAUnitType } from '../pilot/SPADesignation';
import type { IBattleArmorCombatState } from './BattleArmorCombatInterfaces';
import type { CombatLocation } from './CombatLocationTypes';
import type { ICrewFatigueState } from './CrewFatigue';
import type { IEnvironmentalConditions } from './EnvironmentalConditions';
import type { IFogViewState } from './FogView';
import type {
  ImprovisedClubType,
  IUnitDestroyedPayload,
} from './GameSessionAttackEvents';
import type {
  GamePhase,
  DuelSide,
  GameSide,
  GameStatus,
  LockState,
  MoraleLevel,
  SideRecord,
} from './GameSessionCoreTypes';
import type { IRepresentedGroundObjectState } from './GameSessionGroundObjectEvents';
import type {
  IGameEvent,
  ITerrainChangedPayload,
  MapEdge,
} from './GameSessionStatusEvents';
import type { IGameConfig, IGameUnit } from './GameSessionUnitTypes';
import type {
  Facing,
  IHexCoordinate,
  MovementType,
  MovementConversionMode,
  RangeBracket,
} from './HexGridInterfaces';
import type { RangedRules } from './HouseRules';
import type { PSRTrigger } from './PSRTriggerCodes';
import type { IVehicleCombatState } from './VehicleCombatInterfaces';

// Component Damage & Combat State Types
// =============================================================================

/**
 * Tracks component damage for a unit.
 * Each field directly maps to combat mechanics (to-hit modifiers, PSR triggers, heat effects).
 *
 * Component damage as Typed State, Not Strings
 */
export interface IComponentDamageState {
  /** Engine critical hits: 0-3 (3 = destroyed). Each hit adds +5 heat/turn. */
  readonly engineHits: number;
  /** Gyro critical hits: 0-2 (2 = destroyed for standard gyro). Each hit adds +3 PSR modifier. */
  readonly gyroHits: number;
  /** Sensor critical hits: 0-2. Each hit adds +1/+2 to-hit penalty. */
  readonly sensorHits: number;
  /** Life support hits: 0-2. Enables pilot heat damage when damaged. */
  readonly lifeSupport: number;
  /** A cockpit was hit: its pilot is dead, or one of two crew members. */
  readonly cockpitHit: boolean;
  /** Actuator destruction state per actuator type. */
  readonly actuators: Partial<Record<ActuatorType, boolean>>;
  /** Actuator destruction state keyed by combat location when source data carries it. */
  readonly actuatorsByLocation?: Partial<
    Record<CombatLocation, Partial<Record<ActuatorType, boolean>>>
  >;
  /** IDs of destroyed weapons. */
  readonly weaponsDestroyed: readonly string[];
  /**
   * Represented vehicle critical outcomes keyed by vehicle location. Used by
   * later vehicle critical fallthrough so static target-equipment metadata can
   * be reduced by already-applied weapon and stabilizer criticals.
   */
  readonly vehicleCriticalsByLocation?: Partial<
    Record<string, IVehicleCriticalLocationDamageState>
  >;
  /** Number of heat sinks destroyed (reduces dissipation by 1 single / 2 double each). */
  readonly heatSinksDestroyed: number;
  /** Number of jump jets destroyed (reduces max jump MP by 1 each). */
  readonly jumpJetsDestroyed: number;
  /**
   * Damaged Super-Cooled Myomer critical slots. The mount remains functional
   * until the sixth SCM slot is hit; heat effects are modeled separately.
   */
  readonly superCooledMyomerHits?: number;
  /**
   * RISC Emergency Coolant System has taken an equipment critical. Runtime
   * coolant-use and coolant-failure rules consume separate heat-phase state.
   */
  readonly emergencyCoolantSystemDamaged?: boolean;
  /**
   * Autocannons whose first critical only damaged them (Core, PLAYTEST_3).
   * A later critical against the same mounted AC resolves normally.
   */
  readonly playtestAutocannonFirstCrits?: readonly string[];
  /**
   * Combat locations breached by represented equipment-critical branches.
   * Broader exposure, repair, and environment effects are modeled separately.
   */
  readonly breachedLocations?: readonly string[];
}

export interface IVehicleCriticalLocationDamageState {
  readonly weaponsDestroyed?: number;
  readonly weaponsJammed?: number;
  /** The jammed guns the crew may clear; older jams named none. */
  readonly jammedWeaponIds?: readonly string[];
  readonly stabilizerHit?: boolean;
  readonly flightStabilizerHit?: boolean;
}

/**
 * State of a single ammo bin during gameplay.
 */
export interface IAmmoSlotState {
  /** Unique bin identifier */
  readonly binId: string;
  /** Weapon type this ammo feeds */
  readonly weaponType: string;
  /** Location of the ammo bin */
  readonly location: string;
  /** Rounds remaining */
  readonly remainingRounds: number;
  /** Maximum rounds capacity */
  readonly maxRounds: number;
  /** Damage each round contributes when this bin explodes. */
  readonly damagePerRound?: number;
  /** CASE protection represented at this ammo location, when known. */
  readonly caseProtection?: 'none' | 'case' | 'case_ii';
  /** Ordered to be dumped, or dumping now; absent on any other bin. */
  readonly dump?: 'ordered' | 'dumping';
  /**
   * When a coolant pod is used (`coolantPods.ts`). Absent on one that waits
   * until its unit runs too hot, and on every other bin.
   */
  readonly coolant?: 'dump' | 'efficient' | 'off';
  /** Whether this ammo is explosive (for CASE interactions) */
  readonly isExplosive: boolean;
  /** The one-shot weapon this round belongs to. No other weapon can use it. */
  readonly weaponId?: string;
  /** The weapons ordered to draw from this bin first; absent on any other. */
  readonly feeds?: readonly string[];
  /** The guidance its missiles take. Absent on every other round. */
  readonly munition?: import('./AmmoTypes').AmmoMunition;
}

export type INarcPodType = 'homing' | 'ecm' | 'haywire' | 'nemesis';

export interface IINarcPodState {
  /** Team that attached this iNARC pod. */
  readonly teamId: string;
  /** Source-backed iNARC pod type. Homing is the guidance pod. */
  readonly podType: INarcPodType;
  /** Hit location the pod attached to, when known. */
  readonly location?: string;
  /** The pod leaves with its location; absent on pods of older events. */
  readonly shedsWithLocation?: boolean;
}

export type IArtemisFcsKind =
  | 'artemis_iv'
  | 'prototype_artemis_iv'
  | 'artemis_v'
  | 'apollo';

export interface IDestroyedArtemisFcsState {
  /** Source-backed Artemis FCS family whose critical slot was destroyed. */
  readonly kind: IArtemisFcsKind;
  /** Unit location that carried the destroyed FCS. */
  readonly location: string;
  /** Explicit linked launcher id when imported FCS metadata identifies one. */
  readonly linkedWeaponId?: string;
  /** Original critical component name for audit/event replay diagnostics. */
  readonly componentName: string;
}

/** A finite system target (e.g. MASC), or an explicit impossible check.
 * Ordinary piloting checks omit both and derive their target at resolution. */
export type IPSRTriggerTarget = (
  | { readonly fixedTargetNumber?: number; readonly automaticFailure?: never }
  | { readonly automaticFailure: true; readonly fixedTargetNumber?: never }
) & {
  /** This one check takes no ground, though others of its kind do. */
  readonly noGround?: true;
};

/** How far a unit drops in a fall and what it lands in; both default to 0. */
export interface IFallDrop {
  /** Levels fallen, measured to the bottom of the hex it lands in. */
  readonly height?: number;
  readonly waterDepth?: number;
}

export type IPendingPSR = {
  /** Entity/unit that must make the roll */
  readonly entityId: string;
  /** Human-readable reason for the PSR */
  readonly reason: string;
  /** Additional modifier to the piloting skill roll */
  readonly additionalModifier: number;
  /** Optional terrain level/depth associated with terrain-triggered PSRs */
  readonly terrainLevel?: number;
  /** What triggered this PSR */
  readonly triggerSource: string;
  /**
   * Canonical `PSRTrigger` beside the human-readable `reason`, carried on to
   * `IPSRTriggeredPayload.reasonCode` so consumers can filter PSRs by code.
   * May be absent.
   */
  readonly reasonCode?: PSRTrigger;
  /**
   * The drop if this check fails, when the step that raised it crosses levels
   * or water. Without it the unit falls where it stands.
   */
  readonly fallDrop?: IFallDrop;
  /**
   * The leg an actuator hit was in, written only when the battle asks for one
   * roll per leg and phase (`coreRules.ts`).
   */
  readonly actuatorLeg?: CombatLocation;
} & IPSRTriggerTarget;

/**
 * Current state of a unit in the game.
 */
/** `charged` fires for more damage; `discharging` is let go as the turn ends. */
export type PpcCapacitorCharge =
  | 'charging'
  | 'charged'
  | 'discharging'
  | 'fired';

/** One place for infantry in a vehicle. */
export interface ITroopRoom {
  readonly kind: 'compartment' | 'infantryBay' | 'battleArmorBay';
  /** Tons; squads in a battle armor bay. */
  readonly space: number;
}

/** What a platoon or squad takes up aboard, in tons. */
export interface ITransportMass {
  readonly perTrooper: number;
  /** Counted whatever the losses: ammunition, mounts, a whole squad. */
  readonly fixed: number;
  /** Each field gun, counted while its crew lives. */
  readonly guns?: readonly number[];
  /** Space in an infantry bay, which has quarters for a whole platoon. */
  readonly cubicle: number;
}

/** A place inside a carrier. */
export interface IPlaceAboard {
  readonly carrierId: string;
  /** Index into the carrier's `troopRooms`. */
  readonly room: number;
  /** What it takes of that room, by its strength when it went in. */
  readonly space: number;
}

/** A unit aboard another. */
export interface IPassenger extends IPlaceAboard {
  readonly unit: IUnitGameState;
}

/** A unit in a tunnel, as it went in. */
export interface IBelow {
  readonly tunnelId: string;
  readonly entrance: IHexCoordinate;
  /** The turn it went in. */
  readonly since: number;
  /**
   * Where it is to come up, and the turn at whose end. Absent for a reader who
   * was not told (`TunnelExitChosen`).
   */
  readonly comesUp?: { readonly exit: IHexCoordinate; readonly due: number };
  readonly unit: IUnitGameState;
}

/**
 * What a taser or Electric Discharge armor still does to a unit. Every count is
 * the turns left, this one included.
 */
export interface IUnitShock {
  /** The reactor cannot start. */
  readonly shutdownTurns?: number;
  /** The taser of a squad did it: each Heat Phase the unit may roll it off. */
  readonly mayRestart?: true;
  /** `penalty` on shots and piloting rolls. */
  readonly interferenceTurns?: number;
  readonly penalty?: number;
  /** The interference heats the unit as well. */
  readonly heat?: true;
  /** A squad feels its own taser. */
  readonly feedbackTurns?: number;
}

export interface IUnitGameState {
  /** Unit ID */
  readonly id: string;
  /**
   * Construction-side unit type carried into combat for source-backed rules
   * that distinguish BattleMechs from vehicles, aerospace, infantry, battle
   * armor, and ProtoMechs. Undefined preserves legacy synthetic mech states.
   */
  readonly unitType?: string;
  /**
   * Unit mass in tons. Undefined preserves legacy synthetic fixtures, while
   * explicit values allow terrain/load rules to avoid guessing.
   */
  readonly tonnage?: number;
  /**
   * Construction-side movement/motion mode copied into combat state for
   * source-backed rules that distinguish VTOL/WIGE-like airborne targets
   * from generic vehicles. Undefined preserves legacy BattleMech fixtures.
   */
  readonly motionType?: string;
  /**
   * BattleMech chassis posture used by source-backed physical legality gates.
   * Undefined preserves legacy synthetic biped BattleMech fixtures.
   */
  readonly isQuad?: boolean;
  /**
   * BattleMech Tripod configuration (MegaMek 48fcb2f64 `TripodMek.java:111-113`).
   * Undefined for non-tripods to preserve legacy fixture/replay shapes.
   */
  readonly isTripod?: boolean;
  /** A 'Mech's crew of several people; absent means one pilot. */
  readonly crewType?: MechCrewType;
  /**
   * Whether the BattleMech has flipped its arms to the rear this turn.
   * Explicit true blocks source-backed push legality; undefined preserves
   * legacy fixtures without torso/arm posture state.
   */
  readonly armsFlipped?: boolean;
  /**
   * Whether this unit is currently conducting a swarm attack against another
   * unit. Explicit true blocks source-backed physical targetability;
   * undefined preserves legacy fixtures without swarm lifecycle state.
   */
  readonly isSwarming?: boolean;
  /** The battle armor squad attached to this unit by a swarm attack. */
  readonly swarmedByUnitId?: string;
  /**
   * Whether this unit is currently making a death-from-above attack. Explicit
   * true blocks source-backed physical targetability; undefined preserves
   * legacy fixtures without DFA lifecycle state.
   */
  readonly isMakingDFA?: boolean;
  /**
   * Whether this unit is currently making any displacement physical attack
   * (charge/DFA/push). Explicit true blocks charge/DFA targetability.
   */
  readonly isMakingDisplacementAttack?: boolean;
  /**
   * Whether this unit is currently making a push attack. Push legality uses
   * this to distinguish legal counter-pushes from other displacement attacks.
   */
  readonly isPushing?: boolean;
  /**
   * Source-backed TacOps grapple state. A successful grapple records the
   * opposing unit id on both participants; the unit that initiated the
   * grapple sets `isGrappleAttacker`.
   */
  readonly grappledUnitId?: string;
  readonly isGrappleAttacker?: boolean;
  readonly grappledThisRound?: boolean;
  readonly grappleSide?: 'left' | 'right' | 'both';
  readonly isChainWhipGrappled?: boolean;
  /** The tree, girder or limb the unit picked up and still holds. */
  readonly carriedClub?: ImprovisedClubType;
  /**
   * Target id of this unit's active displacement attack. Push legality uses
   * this to prove counter-push ownership when `isPushing` is true.
   */
  readonly displacementAttackTargetId?: string;
  /**
   * Attacker id whose displacement physical attack currently targets this
   * unit. Charge/DFA reject when the owning attacker differs.
   */
  readonly targetedByDisplacementAttackerId?: string;
  /**
   * Whether this unit is currently airborne. Explicit true blocks
   * source-backed physical targetability; undefined preserves legacy fixtures
   * without airborne state.
   */
  readonly isAirborne?: boolean;
  /**
   * Optional building occupancy identifier for shared physical legality.
   * Explicit ids allow physical attacks only when attacker and target occupy
   * the same building.
   */
  readonly occupiedBuildingId?: string;
  /**
   * Whether this unit is currently evading. Explicit true blocks
   * source-backed physical attack declarations by this attacker; undefined
   * preserves legacy fixtures without evasion state.
   */
  readonly isEvading?: boolean;
  /**
   * Whether this unit declared target spotting for indirect fire this turn.
   * The state persists into the same turn's physical phase so source-backed
   * "attacker is spotting" penalties can be applied before turn reset.
   */
  readonly isSpotting?: boolean;
  /** Declared a TAG shot this turn, so spotting costs nothing. */
  readonly firedTag?: boolean;
  /** Target id selected by this turn's spotting declaration. */
  readonly spotTargetId?: string;
  /**
   * Optional source-backed target evasion to-hit bonus. Undefined preserves
   * the normal +1 evasion bonus for explicit evading targets; explicit 0 lets
   * Skilled Evasion state suppress the bonus without clearing evasion.
   */
  readonly evasionBonus?: number;
  /**
   * Whether this unit sprinted during the current turn. Explicit true feeds
   * the source-backed target-sprinted ranged to-hit modifier and
   * sprinting-attacker ranged attack invalidation.
   */
  readonly sprintedThisTurn?: boolean;
  /** It skidded this turn: attacks on it take +2 (Compute.java:3074). */
  readonly skiddedThisTurn?: boolean;
  /** A QuadVee or LAM changed its mode this turn: its shots take +3. */
  readonly convertedThisTurn?: boolean;
  /**
   * Whether this unit is loading or unloading cargo this turn. Explicit true
   * blocks source-backed physical attack declarations by this attacker;
   * undefined preserves legacy fixtures without cargo interaction state.
   */
  readonly isLoadingOrUnloadingCargo?: boolean;
  /**
   * Optional board identity for multi-board combat. When both attacker and
   * target provide explicit ids, source-backed physical declarations require
   * them to match.
   */
  readonly boardId?: string;
  /** Which side this unit belongs to */
  readonly side: GameSide;
  /** Current position */
  readonly position: IHexCoordinate;
  /** Current facing */
  readonly facing: Facing;
  /**
   * Optional MegaMek-style secondary facing for BattleMech torso twist.
   * When absent, combat consumers treat the upper body as aligned with
   * chassis `facing`.
   */
  readonly secondaryFacing?: Facing;
  /**
   * Hexsides each weapon in a directional torso mount is turned from the
   * front, by weapon id. It stays until the mount is turned again.
   */
  readonly mountFacings?: Readonly<Record<string, number>>;
  /** Locations whose directional mount a hit jammed; it turns no more. */
  readonly jammedMounts?: readonly string[];
  /**
   * Hexsides clockwise from the hull to a dual-turret vehicle's front turret.
   * It keeps this bearing until turned again (Tank.java:583-585).
   */
  readonly frontTurretOffset?: number;
  /**
   * Label folded from a saved `FacingChanged.torsoTwist`, where "left" is
   * clockwise (`recordedTorsoTwistFacing`). `secondaryFacing` wins over it,
   * and new battles never set it.
   */
  readonly torsoTwist?: 'left' | 'right';
  /** Current heat */
  readonly heat: number;
  /**
   * External heat already applied this turn. This enforces the source-backed
   * per-turn external heat cap.
   */
  readonly externalHeatThisTurn?: number;
  /**
   * External heat queued by weapon effects for the next Heat Phase. Plasma
   * Cannon BattleMech target heat uses this pending bucket so it is applied
   * with normal heat-phase timing and the external heat cap.
   */
  readonly pendingExternalHeat?: number;
  /**
   * Active BattleMech Inferno/burning marker. Source-backed GO_PRONE
   * movement clears this effect; undefined preserves legacy fixtures that
   * predate explicit Inferno state.
   */
  readonly infernoBurning?: boolean;
  /** Movement this turn */
  readonly movementThisTurn: MovementType;
  /** Hexes moved this turn */
  readonly hexesMovedThisTurn: number;
  /**
   * Set while a move that ends by going prone is under way: the unit drops
   * when the move locks.
   */
  readonly goingProne?: true;
  /**
   * Set while a unit whose move a fall or sideslip ended, or which set off a
   * mine on the way, may still move: the MP and hexes used. Cleared when its movement locks or the turn ends.
   */
  readonly movingOnAfterFall?: {
    readonly mpSpent: number;
    readonly hexesMoved: number;
    /** It set off a mine and is still up. */
    readonly mine?: true;
    /** It found hidden mines on its way. */
    readonly probe?: true;
  };
  /** Its cut-short move did not earn the road bonus, so no later one this turn
   * gets it (`movement/roadBonus.ts`). */
  readonly roadBonusLost?: true;
  /**
   * MP the unit's movement spent this turn and the turn before. Kept only for
   * a unit with the Poor Performance quirk.
   */
  readonly movementMpThisTurn?: number;
  readonly movementMpLastTurn?: number;
  /**
   * Source-backed charge legality state derived from MovementDeclared.steps.
   * True when this turn's movement path included BACKWARDS or backward-lateral
   * steps, which MegaMek rejects for charge movement paths.
   */
  readonly movedBackwardThisTurn?: boolean;
  /**
   * Source-backed DFA legality state derived from MovementDeclared.steps.
   * True when this turn's jump movement used MegaMek's
   * JUMP_MEK_MECHANICAL_BOOSTER path, which cannot be used for DFA.
   */
  readonly usedMechanicalJumpBoosterThisTurn?: boolean;
  /**
   * Pilot gunnery skill copied from the binding `IGameUnit` at
   * session-creation time. Optional for
   * backward compat with synthetic unit fixtures (`createMinimalUnitState`)
   * that do not seed pilot data — `toAIUnitState` falls back to
   * `DEFAULT_GUNNERY` when absent. It changes in a battle only when another
   * of the crew takes the guns (`crewSkills`).
   */
  readonly gunnery?: number;
  /**
   * Pilot piloting skill copied from the binding `IGameUnit` at
   * session-creation time. Same fallback
   * semantics as `gunnery` — `DEFAULT_PILOTING` applies when absent.
   */
  readonly piloting?: number;
  /**
   * Canonical SPA ids copied from the session unit binding so rules projection
   * and commit validation can resolve pilot abilities without reaching back
   * into the campaign vault.
   */
  readonly pilotSpas?: readonly string[];
  /** Represented construction gyro type copied from the session unit binding. */
  readonly gyroType?: string;
  /**
   * Set only for the cockpits that change a piloting roll
   * (`cockpitPilotingModifiers`); the torso-mounted one also changes what
   * sensor hits do (`sensorDamage`).
   */
  readonly cockpitType?: string;
  /** Total heat sinks on unit (default: 10 if omitted by legacy fixtures). */
  readonly heatSinks?: number;
  /** Heat-sink rating used for dissipation and destroyed-sink debits. */
  readonly heatSinkType?: 'single' | 'double';
  /** Triple-strength myomer installed; active physical damage doubles at heat 9+. */
  readonly hasTSM?: boolean;
  /**
   * Industrial triple-strength myomer: double melee damage at any heat, and
   * never faster (MegaMek 48fcb2f64 Mek.java:1591-1612).
   */
  readonly hasIndustrialTSM?: boolean;
  /** An IndustrialMech, whose sensors fail at the first hit. */
  readonly hasIndustrialStructure?: boolean;
  /**
   * An IndustrialMech on a combustion or fuel cell engine: standing up builds
   * no heat (MegaMek 48fcb2f64 MovePathHandler.java:3040-3047).
   */
  readonly standsWithoutHeat?: boolean;
  /** Locations with structure that takes more or less than the damage. */
  readonly structureTypeByLocation?: StructureTypeByLocation;
  /** What a FrankenMek's unlike legs add to every piloting roll. */
  readonly unlikeLegsModifier?: number;
  /** MASC installed; activation is explicit per combat state/intent. */
  readonly hasMASC?: boolean;
  /** Supercharger installed; activation is explicit per combat state/intent. */
  readonly hasSupercharger?: boolean;
  /** Drone operating system installed; EMP effects apply a source-backed +2 roll modifier. */
  readonly hasDroneOS?: boolean;
  /**
   * Mounted C3 equipment projected from catalog/full-unit data. This records
   * source-backed roles for later network assembly without implying the unit
   * is already connected to an `IGameState.c3Network`.
   */
  readonly c3Equipment?: readonly IC3EquipmentMountState[];
  /** MASC active for this movement declaration. */
  readonly activeMASC?: boolean;
  /** Supercharger active for this movement declaration. */
  readonly activeSupercharger?: boolean;
  /** A MASC check was rolled this turn; it is not rolled again, and the use counts. */
  readonly mascUsedThisTurn?: boolean;
  /** A Supercharger check was rolled this turn. */
  readonly superchargerUsedThisTurn?: boolean;
  /** Consecutive previous turns of MASC use, for source-backed failure TNs. */
  readonly mascTurnsUsed?: number;
  /** Consecutive previous turns of Supercharger use, for source-backed failure TNs. */
  readonly superchargerTurnsUsed?: number;
  /**
   * MegaMek-style MASC failure-level decay marker. After a turn where the
   * level increased, the next idle turn drops an extra level before clearing
   * this marker.
   */
  readonly mascFailureLevelIncreasedLastTurn?: boolean;
  /**
   * MegaMek-style Supercharger failure-level decay marker. Mirrors the MASC
   * counter lifecycle for the separate Supercharger failure target.
   */
  readonly superchargerFailureLevelIncreasedLastTurn?: boolean;
  /**
   * Explicit BattleMech Partial Wing jump bonus after source-backed equipment
   * hydration. Undefined means no supported Partial Wing combat state.
   */
  readonly partialWingJumpBonus?: number;
  /**
   * Talon equipment projected into combat state. UnitHydration derives this
   * from leg critical slots for catalog units; undefined preserves synthetic
   * fixtures that do not carry mounted talon equipment. For quad/non-biped
   * BattleMechs, MegaMek stores the front leg talon checks on arm locations.
   */
  readonly leftLegHasTalons?: boolean;
  readonly rightLegHasTalons?: boolean;
  readonly leftArmHasTalons?: boolean;
  readonly rightArmHasTalons?: boolean;
  /**
   * Claw equipment projected into combat state. UnitHydration derives this
   * from arm critical slots for catalog units; undefined preserves synthetic
   * fixtures that do not carry mounted claw equipment.
   */
  readonly leftArmHasClaw?: boolean;
  readonly rightArmHasClaw?: boolean;
  /**
   * Represented carried-cargo state for object-carry physical legality. This
   * does not declare pickup/throw lifecycle support; it only preserves the
   * source-backed arm lockout once a caller supplies carried-cargo state.
   */
  readonly leftArmCarryingCargo?: boolean;
  readonly rightArmCarryingCargo?: boolean;
  readonly carriedGroundObjectIds?: readonly string[];
  /** BattleMech stealth armor installed; active effects still require own ECM support. */
  readonly hasStealthArmor?: boolean;
  /** How that armor is switched; absent means on. */
  readonly stealthArmorOn?: boolean;
  /** The ordered setting, until the next turn starts. */
  readonly pendingStealthArmorOn?: boolean;
  /** How each arm's shield is held, once ordered; none before that. */
  readonly shieldModes?: Readonly<
    Partial<
      Record<
        'left_arm' | 'right_arm',
        import('./GameSessionStatusEvents').ShieldMode
      >
    >
  >;
  /** Hits each arm's shield has taken, each 1 point off its capacity. */
  readonly shieldDamage?: Readonly<
    Partial<Record<'left_arm' | 'right_arm', number>>
  >;
  /** A Radical Heat Sink System is mounted; it starts switched off. */
  readonly hasRadicalHeatSinks?: boolean;
  /** Switched on for this turn only. */
  readonly radicalHeatSinksOn?: boolean;
  /** Turns of use in a row, which drive its failure roll. */
  readonly radicalHeatSinkUses?: number;
  /** Its roll was made this turn. */
  readonly radicalHeatSinkUsed?: boolean;
  /** The last turn was one of use, so the next rest takes 2 off the count. */
  readonly radicalHeatSinkWentUp?: boolean;
  /** A failed roll destroyed it. */
  readonly radicalHeatSinksFailed?: boolean;
  /** The system was damaged when this turn's movement ended. */
  readonly radicalHeatSinksDamagedInMovement?: boolean;
  /** A Flawed Cooling System has broken: 5 more heat each turn. */
  readonly coolingFlawActive?: boolean;
  /** A Blue Shield Particle Field Damper is mounted; it starts switched off. */
  readonly hasBlueShield?: boolean;
  readonly blueShieldOn?: boolean;
  /** The ordered setting, until the next turn starts. */
  readonly pendingBlueShieldOn?: boolean;
  /** Turns the damper has run, which drive its failure roll. */
  readonly blueShieldTurns?: number;
  readonly blueShieldBurnedOut?: boolean;
  /** The PPCs with a capacitor on a unit without critical slots. */
  readonly capacitorWeaponIds?: readonly string[];
  /** Each PPC whose capacitor holds or takes a charge; absent is empty. */
  readonly ppcCapacitors?: Readonly<Record<string, PpcCapacitorCharge>>;
  /** The mode its ECM suites were switched to; absent means as built. */
  readonly ecmMode?: ECMMode;
  /** The ordered ECM mode, until the next turn starts. */
  readonly pendingECMMode?: ECMMode;
  /** What Variable Range Targeting is set to; absent means long. */
  readonly variableRangeMode?: VariableRangeMode;
  /** The ordered setting, until the next turn starts. */
  readonly pendingVariableRangeMode?: VariableRangeMode;
  /** Shut down by order: it starts up only by order. */
  readonly manualShutdown?: boolean;
  /**
   * ECM suites and active probes built into the unit. Where they reach in the
   * battle is derived from them (`electronicWarfareFromUnits`).
   */
  readonly ecmSuites?: readonly IECMSuiteMount[];
  readonly activeProbes?: readonly IActiveProbeMount[];
  /** Mine dispensers built into the unit, with the loads each has left. */
  readonly mineDispensers?: readonly IMineDispenser[];
  /**
   * This turn: ordered to lay mines after its move, or done laying them, which
   * keeps it from firing.
   */
  readonly minelaying?: 'ordered' | 'laid';
  /** Armor remaining per location */
  readonly armor: Record<string, number>;
  /** Structure remaining per location */
  readonly structure: Record<string, number>;
  /**
   * Starting internal-structure points per location, captured at session
   * creation. Used by the retreat trigger to compute
   * `sum(starting - current) / sum(starting)` — the
   * points-of-internal-structure ratio (NOT the legacy
   * count-of-destroyed-locations ratio).
   *
   * Optional for backward compat: when missing or empty, callers fall back
   * to the legacy ratio. Producers (CompendiumAdapter, session builders)
   * SHALL seed this with the unit's full starting internal structure so
   * the trigger fires at the correct damage threshold.
   */
  readonly startingInternalStructure?: Record<string, number>;
  /** Destroyed locations */
  readonly destroyedLocations: readonly string[];
  /**
   * Represented Artemis FCS equipment critical lifecycle. Entries are
   * location-scoped so runner snapshots remove guidance from same-location
   * launchers without inferring exact launcher/FCS allocation authoring.
   */
  readonly destroyedArtemisFcs?: readonly IDestroyedArtemisFcsState[];
  /** Destroyed equipment */
  readonly destroyedEquipment: readonly string[];
  /** Ammo remaining per weapon */
  readonly ammo: Record<string, number>;
  /** Hits of the pilot, or of everybody in a crew (`crewSeats.ts`). */
  readonly pilotWounds: number;
  /** Hits a pilot with a named crew brought in, on top of `pilotWounds`. */
  readonly pilotExtraHits?: number;
  /**
   * Source-backed RPG Toughness numeric crew value for consciousness checks.
   * Undefined preserves default behavior when the RPG Toughness option was not
   * enabled or hydrated.
   */
  readonly pilotToughness?: number;
  /** Is pilot conscious? Of a crew: is anyone? */
  readonly pilotConscious: boolean;
  /** Each seat of `crewType`, once one is not active (`crewSeats.ts`). */
  readonly crewSeats?: PerCrewSeat<CrewSeatStatus>;
  /** From `IGameUnit`; `gunnery` and `piloting` are those of who does it now. */
  readonly crewSkills?: PerCrewSeat<ICrewSeatSkills>;
  /** The seat driving a command console with `crewSkills`, or that swapped. */
  readonly seatAtControls?: number;
  /** A command console's crew swaps when the turn ends, or has just done so. */
  readonly crewSwap?: 'ordered' | 'done';
  /** Is unit destroyed? */
  readonly destroyed: boolean;
  /** Canonical destruction cause once destroyed. */
  readonly destructionCause?: IUnitDestroyedPayload['cause'];
  /** Lock state for current phase */
  readonly lockState: LockState;
  /** Pending action (if planning) */
  readonly pendingAction?: unknown;
  /** Cumulative damage taken this phase (for 20+ damage PSR trigger) */
  readonly damageThisPhase?: number;
  /** Component damage tracking (engine, gyro, sensors, actuators, etc.) */
  readonly componentDamage?: IComponentDamageState;
  /** Unit is prone (fallen) */
  readonly prone?: boolean;
  /** Unit is bogged down or otherwise stuck and cannot voluntarily move. */
  readonly isStuck?: boolean;
  /**
   * Present (and true) only while a stuck unit may jump free: a failed
   * ground-movement bog-down grants it. Cleared with stuck, never written as
   * false. Persistent; the per-turn movement reset leaves it alone.
   */
  readonly canUnstickByJumping?: boolean;
  /** Unit is in a hull-down defensive position. */
  readonly hullDown?: boolean;
  /**
   * True when the unit entered its current hull-down state through a backward
   * movement step. MegaMek uses this to flip vehicle hull-down protected-facing
   * hit-location behavior from front-facing to rear-facing cover.
   */
  readonly hullDownEnteredBackwards?: boolean;
  /** Unit is bracing and cannot change secondary facing. */
  readonly isBracing?: boolean;
  /** Unit is shut down (reactor offline) */
  readonly shutdown?: boolean;
  /** Remaining EMP minefield interference duration in turns. */
  readonly empInterferenceTurns?: number;
  /** Remaining EMP minefield shutdown duration in turns. */
  readonly empShutdownTurns?: number;
  /** What a taser or Electric Discharge armor still does to it (`tasers.ts`). */
  readonly shock?: IUnitShock;
  /**
   * iATM Improved Magnetic Pulse warheads that hit this turn and the turn
   * before; on a battle armor squad, the troopers disabled
   * (damage/improvedMagneticPulse.ts).
   */
  readonly impHits?: number;
  readonly impHitsLastTurn?: number;
  /** Not fusion powered: such a unit loses no MP and takes no pulse heat. */
  readonly nonFusionEngine?: boolean;
  /** Ammo bin state tracking */
  readonly ammoState?: Record<string, IAmmoSlotState>;
  /**
   * Optional catalog-hydrated critical-slot manifest. When present, combat
   * critical resolution uses it instead of the synthetic default manifest so
   * ammo/equipment slots are hittable and replayed slot destruction is stable.
   */
  readonly criticalSlotManifest?: CriticalSlotManifest;
  /**
   * Optional per-location armor type projected from construction data or test
   * fixtures. Missing keys are treated as standard armor for combat effects
   * that care about special armor behavior.
   */
  readonly armorTypeByLocation?: Readonly<Record<string, string>>;
  /**
   * Per-location ammo explosion containment projected from mounted CASE
   * equipment. `case` and `case_ii` are explicit protection levels; missing
   * keys mean the location has no CASE protection.
   */
  readonly caseProtection?: Readonly<Record<string, 'case' | 'case_ii'>>;
  /** The seat fires when something explodes inside; see `ejection.ts`. */
  readonly autoEject?: boolean;
  /** Undamaged armor by location, kept for CASE II units only. */
  readonly startingArmor?: Readonly<Record<string, number>>;
  /** Pending piloting skill rolls to resolve */
  readonly pendingPSRs?: readonly IPendingPSR[];
  readonly weaponsFiredThisTurn?: readonly string[];
  /**
   * The unit declared a charge or a jump attack this turn, so it has no weapon
   * fire and cannot spot (`physicalAttacks/chargeAndFire.ts`).
   */
  readonly madeMovementAttackThisTurn?: boolean;
  /**
   * Mounted weapon location by runtime weapon id. Used by physical legality
   * gates to distinguish arm-fired weapons from torso/head/leg weapons.
   */
  readonly weaponLocationById?: Readonly<Record<string, string>>;
  /** Launchers with an Apollo fire control system, working or not. */
  readonly apolloWeaponIds?: readonly string[];
  /** Damage, reach and ammunition of each weapon, working or not. */
  readonly weaponFirepowerById?: IGameUnit['weaponFirepowerById'];
  /** How a platoon or a squad fires each weapon. */
  readonly smallUnitWeaponsById?: IGameUnit['smallUnitWeaponsById'];
  readonly edgePointsRemaining?: number;
  /**
   * Pilot SPA ids available to attack/to-hit resolvers. Kept as catalog ids
   * (for example `weapon-specialist`) so modifier helpers can canonicalize
   * legacy underscore spellings themselves.
   */
  readonly abilities?: readonly string[];
  /**
   * Explicit represented neural-interface state for VDNI/BVDNI/TCP effects.
   * Undefined preserves legacy implicit-active fixtures; false models an
   * installed implant that is not jacked into the unit for this combat state.
   */
  readonly neuralInterfaceActive?: boolean;
  /** Native game option and construction evidence retained independently. */
  readonly neuralInterfaceMode?: IGameConfig['neuralInterfaceMode'];
  readonly hasDNICockpitMod?: IGameUnit['hasDNICockpitMod'];
  /** Campaign fatigue and the round it has reached (`crewFatigue.ts`). */
  readonly crewFatigue?: ICrewFatigueState;
  /** Flat SPA designation fields consumed by the to-hit modifier pipeline. */
  readonly designatedWeaponType?: string;
  readonly designatedWeaponCategory?: string;
  readonly designatedTargetId?: string;
  readonly designatedRangeBracket?: RangeBracket;
  readonly designatedEnvironment?: string;
  /** Set only when the battle's weather changes a piloting roll. */
  readonly pilotingWeather?: Pick<
    IEnvironmentalConditions,
    'precipitation' | 'wind'
  >;
  /** Set only when the battle plays the Core leg damage house rule. */
  readonly coreLegDamage?: true;
  /** Set only when the battle plays the Core rule for 'Mechs without legs. */
  readonly coreLeglessImmobile?: true;
  /** Set only when the battle plays the Core rule for breached legs. */
  readonly coreBreachedLeg?: true;
  /** Set only when the battle plays the Core rule for clearing jams. */
  readonly coreJamClearing?: true;
  /** Set only when the battle plays the Core rule for autocannon criticals. */
  readonly coreAutocannonHits?: true;
  /** Set only when the battle plays the Core rule for flamers. */
  readonly coreFlamers?: true;
  /** Set only when the battle plays one consciousness roll a phase. */
  readonly coreConsciousness?: true;
  /** The battle's gravity, unless it is 1 G. */
  readonly gravity?: number;
  /** The battle's air, wind and temperature, unless all are ordinary. */
  readonly airConditions?: Partial<IEnvironmentalConditions>;
  /** The gun Sandblaster was taken for; a pilot may be a specialist in another. */
  readonly designatedClusterWeaponType?: string;
  /** The kind of unit Human TRO was taken for. */
  readonly designatedUnitType?: SPAUnitType;
  /** Points a Cowl quirk has stopped this battle. */
  readonly cowlDamage?: number;
  /** Unit and weapon quirk ids available to attack/to-hit resolvers. */
  readonly unitQuirks?: readonly string[];
  /** Set on the unit whose pilot leads the force and rolls its initiative. */
  readonly commandsForce?: true;
  /** Set on a Clan unit with Improved Sensors, which reach a hex farther. */
  readonly clanSensors?: true;
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
  /** Explicit source-backed HQ initiative bonus for force-level initiative. */
  readonly initiativeHQBonus?: number;
  /** Explicit source-backed command initiative bonus for force-level initiative. */
  readonly initiativeCommandBonus?: number;
  /** Source-backed equipment context for deriving force-level initiative. */
  readonly initiativeEquipment?: IGameUnit['initiativeEquipment'];
  /**
   * True when a mounted Targeting Computer is projected into combat state from
   * catalog/full-unit equipment or critical slots. This is distinct from
   * Triple-Core Processor's called-shot-only TC-style eligibility.
   */
  readonly targetingComputerEquipment?: boolean;
  readonly isDodging?: boolean;
  /** Rotary autocannons that jammed as they fired; the crew may clear them. */
  readonly rotaryJams?: readonly {
    readonly weaponId: string;
    readonly weaponName: string;
  }[];
  /** A demolition charge the troopers work on, and for how many turns. */
  readonly layingCharges?: {
    readonly hex: IHexCoordinate;
    readonly turns: number;
  };
  /** The phase it was recorded to sit out (`IPhaseChangedPayload.sittingOut`). */
  readonly sitsOutPhase?: GamePhase;
  /**
   * Infantry that came off a living host, or got off its carrier, this turn does
   * nothing more in it (one mark in MegaMek too, Entity.java:10801, 10976).
   */
  readonly cameOffHost?: boolean;
  /** The crew clears them this turn (`clearingTakesAttacks`). */
  readonly clearingJams?: boolean;
  /** Weapons that are jammed (UAC/RAC jam mechanic) */
  readonly jammedWeapons?: readonly string[];
  /** Target has Narc beacon attached */
  readonly narcedBy?: readonly string[];
  /** Target has iNARC pods attached; variant effects are resolved separately. */
  readonly iNarcPods?: readonly IINarcPodState[];
  /** Pods that hit this turn; they count from the next one. */
  readonly pendingPods?: readonly {
    readonly marker: 'narc' | 'inarc';
    readonly teamId: string;
    readonly podType?: INarcPodType;
    readonly location?: string;
  }[];
  /** Where each team's Narc pods sit, for pods that leave with a location. */
  readonly narcPods?: readonly {
    readonly teamId: string;
    readonly location?: string;
  }[];
  /** Target is TAG-designated this turn */
  readonly tagDesignated?: boolean;
  /** The sides whose TAG marks it this turn: see `isMarkedFor`. */
  readonly taggedBy?: readonly GameSide[];
  /**
   * Lit for this phase by another unit's searchlight. A unit with its own
   * light on is lit too: read both through `isLit`.
   */
  readonly isIlluminated?: boolean;
  /** A light mounted on a unit that is no 'Mech or vehicle; those carry one. */
  readonly hasSearchlight?: boolean;
  /**
   * Gear that opens ground to a vehicle (`vehicleTerrain.ts`). A fully
   * amphibious one floats on water.
   */
  readonly terrainGear?: readonly ('bulldozer' | 'cycle' | 'amphibious')[];
  /** Room for infantry inside the vehicle, in the order of its record. */
  readonly troopRooms?: readonly ITroopRoom[];
  /**
   * How many units ride in it; absent for none. Counted from the state's
   * `passengers` by their owner, `gameState/passengerState.ts`.
   */
  readonly passengersAboard?: number;
  /** What a platoon or squad takes up aboard; absent: nobody can carry it. */
  readonly transportMass?: ITransportMass;
  /**
   * Battle armor that closes its own holes, or a vehicle without sealing;
   * recorded only in harmful air.
   */
  readonly airSeal?: 'harjel' | 'none';
  /**
   * The unit's searchlight, in a battle that opened with searchlights; absent
   * in any other battle and on a unit that carries none.
   */
  readonly searchlight?: 'on' | 'off' | 'destroyed';
  /**
   * The ghost target named this turn for each piece of gear that makes them;
   * null for none, or once rolled for (`ghostTargetOrders.ts`).
   */
  readonly ghostTargetOrders?: Readonly<Record<string, string | null>>;
  /** Gear switched over to ghost targets (`ghostTargetSwitches`). */
  readonly ghostTargetSwitches?: Readonly<Record<string, boolean>>;
  /** The same as ordered, until the next turn starts. */
  readonly pendingGhostTargetSwitches?: Readonly<Record<string, boolean>>;
  /** Ghost targets that protect the unit this turn, 3 at most. */
  readonly ghostTargetCover?: number;
  /** Ghost targets that jam the unit's own fire this turn, 3 at most. */
  readonly ghostTargetJamming?: number;
  /**
   * Bot-controlled unit has committed to retreat. Set true by
   * `RetreatTriggered` reducer; never
   * cleared back to false in the same match (one-way latch).
   */
  readonly isRetreating?: boolean;
  /**
   * The concrete edge the unit is heading toward once retreating. Set
   * once on `RetreatTriggered`
   * and locked. `undefined` until retreat begins.
   */
  readonly retreatTargetEdge?: MapEdge;
  /**
   * Set `true` by the `UnitRetreated` reducer once a retreating unit
   * reaches its target
   * map edge. Victory-check treats `hasRetreated` as "no longer
   * participating" (equivalent to destroyed for side-elimination
   * purposes) but keeps it distinct from `destroyed` so post-battle
   * summaries can list withdrawn units separately from combat losses.
   */
  readonly hasRetreated?: boolean;
  /**
   * The fleeing unit that carried this one off the map: it is captured, not
   * withdrawn. Set together with `hasRetreated`.
   */
  readonly capturedBy?: string;
  /**
   * Pilot has ejected from this unit. The chassis remains available for
   * post-battle accounting, but the unit no longer participates in combat
   * action queues, target lists, objectives, or side-survival checks.
   */
  readonly hasEjected?: boolean;
  /**
   * Set `true` by the `WithdrawalDeclared` reducer when a human player
   * declares
   * withdrawal for this unit, or when the Forced Withdrawal rule
   * auto-withdraws it. Distinct from `isRetreating` (which is the
   * bot-only damage-trigger latch) so the two entry points stay
   * traceable — but both converge on the same edge-exit machinery via
   * `retreatTargetEdge`. Sticky for the rest of the match (one-way
   * latch); the player cannot cancel a declared withdrawal.
   */
  readonly isWithdrawing?: boolean;
  /** The turn the unit ended crippled for the first time. */
  readonly crippledInTurn?: number;
  /**
   * The player who commands this unit of a shared battle after the last
   * `UnitControlChanged` event. Absent until a first change; its owner
   * commands it then.
   */
  readonly controllerPlayerId?: string;
  /**
   * Runtime override for MegaMek-style entity height() above elevation.
   * Movement projection/commit reads this before import-time movement
   * capability height so conversion or mount-state events can affect bridge
   * clearance without rebuilding the whole session cache.
   */
  readonly unitHeight?: number;
  /**
   * Runtime conversion state for represented LAM / QuadVee style units.
   * Movement capability profiles translate this into the active unit height.
   */
  readonly conversionMode?: MovementConversionMode | number;
  /**
   * Pending represented CONVERT_MODE steps already chosen this movement phase.
   * Movement projection and commit validation consume this before later path MP.
   */
  readonly pendingConversionStepCount?: number;
  /** Pending MP reserved by represented CONVERT_MODE steps this movement phase. */
  readonly pendingConversionMpCost?: number;
  /**
   * Pending represented VTOL/WiGE UP/DOWN altitude-control steps already chosen
   * this movement phase. Projection and commit validation reserve this before
   * later path MP.
   */
  readonly pendingAltitudeControlStepCount?: number;
  /** Pending MP reserved by represented VTOL/WiGE altitude-control steps. */
  readonly pendingAltitudeControlMpCost?: number;
  /**
   * Runtime LAM AirMek WiGE elevation selected through UP/DOWN altitude
   * controls. Kept separate from aerospace altitude: MegaMek treats grounded
   * AirMek WiGE elevation as terrain-board elevation while aerospace altitude
   * stays 0 until full airborne flight rules take over.
   */
  readonly lamAirMekAltitude?: number;
  /**
   * Runtime mounted-infantry state. `false` forces conventional infantry
   * height to 0; `true` uses the runtime or imported mount height when known.
   */
  readonly infantryMounted?: boolean;
  /** Runtime mount height for conventional infantry mount/dismount updates. */
  readonly infantryMountHeight?: number;
  /**
   * Per-type combat-behavior envelope.
   *
   * Aerospace / protomech / infantry / BA units carry their per-type combat
   * struct here so renderers and fog redaction read a single channel. 'Mech
   * units leave this `undefined`.
   *
   * Producers: `createInitialUnitState` (initial seed); per-type reducers
   * (combat events update the inner `state` and replace the envelope).
   *
   * Consumers: `unitStateToToken` (projection); fog-of-war redaction.
   */
  readonly combatState?:
    | { readonly kind: 'aero'; readonly state: IAerospaceCombatState }
    | { readonly kind: 'vehicle'; readonly state: IVehicleCombatState }
    | { readonly kind: 'proto'; readonly state: IProtoMechCombatState }
    | { readonly kind: 'platoon'; readonly state: IInfantryCombatState }
    | { readonly kind: 'squad'; readonly state: IBattleArmorCombatState };
}

export interface IGameTerrainOverride {
  readonly hex: IHexCoordinate;
  readonly terrain: string;
  readonly elevation?: number;
  readonly reason?: ITerrainChangedPayload['reason'];
  readonly sourceEventId?: string;
  readonly sourceUnitId?: string;
  readonly optionalRule?: string;
}

/**
 * Represented battle-wide minefield state keyed by canonical `"q,r"` hex.
 * This supports explicit scenario/session minefield tags without claiming
 * clearing/sweeper or non-conventional type behavior parity.
 */
export type RepresentedMinefieldType =
  | 'conventional'
  | 'command-detonated'
  | 'vibrabomb'
  | 'active'
  | 'emp'
  | 'inferno';

/** One mine dispenser: where it is mounted and the loads left in it. */
export interface IMineDispenser {
  readonly location: string;
  readonly loads: number;
}

export interface IRepresentedMinefieldState {
  /** Omitted preserves legacy represented conventional mine fixtures. */
  readonly type?: RepresentedMinefieldType;
  readonly damagePerLeg: number;
  /** Optional MegaMek-aligned density for represented detonation target thresholds. */
  readonly density?: number;
  /** Optional mine setting/sensitivity in tons for represented vibrabomb/EMP triggers. */
  readonly setting?: number;
  /** Explicit already-detonated entries do not trigger represented damage. */
  readonly detonated?: boolean;
  /** Hidden minefields remain active but are not revealed to all sides yet. */
  readonly hidden?: boolean;
  /** A revealed hidden minefield is public state for later replay/projection. */
  readonly revealed?: boolean;
  /** Sides that detected this hidden minefield before public reveal. */
  readonly detectedBySides?: readonly GameSide[];
  readonly source?: 'scenario' | 'event' | 'test';
}

/** Demolition charges set in a building, for their side to set off. */
export interface IDemolitionCharge {
  readonly hex: IHexCoordinate;
  readonly side: GameSide;
  readonly damage: number;
  /** Who set it this weapon phase, until that phase's losses are counted. */
  readonly setBy?: { readonly unitId: string; readonly turns: number };
  /** The unit that gave the order; it explodes at the end of the turn. */
  readonly setOffBy?: string;
}

/**
 * Overall game state derived from events.
 */
export interface IGameState {
  /** From the opening; see `IGameCreatedPayload.directResolution`. */
  readonly directResolution?: true;
  /** From the opening; see `IGameCreatedPayload.wholeTorsoLoss`. */
  readonly wholeTorsoLoss?: true;
  /** From the opening; see `IGameCreatedPayload.meleeDamageOnce`. */
  readonly meleeDamageOnce?: true;
  /** From the opening; see `IGameCreatedPayload.minesMetOnTheWay`. */
  readonly minesMetOnTheWay?: true;
  /** From the opening; see `IGameCreatedPayload.movementHeatWaits`. */
  readonly movementHeatWaits?: true;
  /** New hidden battles measure sensor range along an aircraft's flight. */
  readonly flightSight?: true;
  /** Derived only from the recorded live turn release. Absent for older battles. */
  readonly sequencedTurns?: true;
  /** Immutable projection of the opening choices, never an editable encounter option. */
  readonly rangedRules?: RangedRules;
  /** The house rule of the opening. Owner: `electronicWarfare/lineRule.ts`. */
  readonly ecmLineEndsOnly?: true;
  /** House rules of the opening. Owner: `electronicWarfare/coreElectronics.ts`. */
  readonly coreC3UnderEcm?: true;
  readonly coreProbeSmoke?: true;
  readonly coreProbeEcm?: true;
  /** An optional rule of the opening. Owner: `electronicWarfare/probeWoodsRule.ts`. */
  readonly probesSeeThroughWoods?: true;
  /** An optional rule of the opening. Owner: `electronicWarfare/ghostTargets.ts`. */
  readonly ghostTargets?: true;
  /**
   * Armor, structure and troopers each unit had at the opening, kept only when
   * damage decides the turn limit. Owner: `turnLimitOutcome.ts`.
   */
  readonly pointsAtOpening?: Readonly<Record<string, number>>;
  /**
   * The Cripple victory condition, from the opening. Absent: the battle has no
   * such condition. Owner: `objectives/crippleVictory.ts`.
   */
  readonly crippleVictory?: {
    readonly threshold: number;
    readonly crippledAtStart: readonly string[];
  };
  /**
   * The Force Enemy Retreat victory condition, from the opening. Owner:
   * `objectives/retreatVictory.ts`.
   */
  readonly retreatVictory?: true;
  /**
   * Set when the opening records the custom objective. Owner:
   * `objectives/customVictory.ts`.
   */
  readonly customVictory?: { readonly description?: string };
  /** The custom objective result one side claims, until the other answers. */
  readonly victoryProposal?: {
    readonly by: DuelSide;
    readonly winner: DuelSide | 'draw';
  };
  /**
   * What the battle is fought over, from the opening. Absent: the enemy force.
   * Owner: `objectives/battleMission.ts`.
   */
  readonly mission?: IBattleMission & {
    readonly crippledAtStart: readonly string[];
  };
  /**
   * Units still on their way, as they will arrive, the turn they are due and
   * the hex their side chose for them. One that comes inside a vehicle has its
   * place there instead of a hex.
   * Absent when none is. Owner: `utils/gameplay/reinforcements.ts`.
   */
  readonly reinforcements?: Readonly<
    Record<
      string,
      {
        readonly turn: number;
        readonly unit: IUnitGameState;
        readonly hex?: IHexCoordinate;
        readonly aboard?: IPlaceAboard;
      }
    >
  >;
  /**
   * Units aboard another, as they went in; the position is the carrier's when
   * it is needed. Absent when none is. Owner: `gameState/passengerState.ts`.
   */
  readonly passengers?: Readonly<Record<string, IPassenger>>;
  /**
   * Units in tunnels. Absent when none is. Owner: `gameState/belowState.ts`.
   */
  readonly below?: Readonly<Record<string, IBelow>>;
  /** Victory points so far, in a battle for control points. */
  readonly victoryPoints?: Readonly<Record<MissionSide, number>>;
  /** Only in a fogged battle's view on a player's device. */
  readonly fogView?: IFogViewState;
  /** Game ID */
  readonly gameId: string;
  /** Current status */
  readonly status: GameStatus;
  /** Current turn number */
  readonly turn: number;
  /** Current phase */
  readonly phase: GamePhase;
  /** Initiative winner this turn */
  readonly initiativeWinner?: GameSide;
  /** Side that moves first this turn */
  readonly firstMover?: GameSide;
  /** Free-for-all battles only: every side, first to act first, this turn. */
  readonly sideOrder?: readonly GameSide[];
  /** Index of next unit to act (for alternating phases) */
  readonly activationIndex: number;
  /** Per-unit states */
  readonly units: Record<string, IUnitGameState>;
  /** Optional tactical C3 network snapshot used by attack projection/commit. */
  readonly c3State?: IC3NetworkState;
  /** Event-sourced terrain mutations keyed by canonical `"q,r"` hex. */
  readonly terrainOverrides?: Record<string, IGameTerrainOverride>;
  /** Where the wind blows, once a fire has burned. */
  readonly windDirection?: Facing;
  /** Represented battle-wide minefield damage keyed by canonical `"q,r"` hex. */
  readonly minefields?: Readonly<Record<string, IRepresentedMinefieldState>>;
  readonly demolitionCharges?: readonly IDemolitionCharge[];
  /** Lost arms and legs lying in each hex, keyed by `"q,r"`. */
  readonly limbsInHex?: Readonly<Record<string, number>>;
  /** Represented carryable ground objects keyed by object id. */
  readonly groundObjects?: Readonly<
    Record<string, IRepresentedGroundObjectState>
  >;
  /** Events this turn for display */
  readonly turnEvents: readonly IGameEvent[];
  /** Game result (if completed) */
  readonly result?: {
    readonly winner: GameSide | 'draw';
    readonly reason: string;
  };
  /**
   * Scenario
   * objective markers keyed by canonical `"q,r"` hex coordinate.
   * Carried on the derived state so victory evaluation, control
   * detection, and rendering all read one channel — `IHex` is never
   * modified. A session with no objectives leaves this `undefined` or
   * `{}` and behaves identically to a destruction-only scenario.
   */
  readonly objectives?: Record<string, IObjectiveMarker>;
  /**
   * In-battle per-side morale. Every side starts at `STEADY`; the
   * `MoraleShifted` reducer mutates this in response to combat events.
   * Reconstructed deterministically by replaying the event log.
   * Independent of campaign-layer morale.
   */
  readonly battleMorale?: SideRecord<MoraleLevel>;
  /**
   * Optional battle-wide electromagnetic interference condition. Initiative
   * consumes this only where a source-backed rule names EMI explicitly.
   */
  readonly electromagneticInterference?: boolean;
  /**
   * Optional battle-wide C3 network state. Combat phases consume explicit
   * C3/C3i networks when scenario/session builders provide them. Runner
   * initial state can seed conservative unambiguous networks from hydrated
   * mounted C3 equipment; ambiguous multi-network formation remains explicit.
   */
  readonly c3Network?: IC3NetworkState;
}

/**
 * Game session with events and derived state.
 */
export interface IGameSession {
  /** Session ID */
  readonly id: string;
  /** Stable match ID used by multiplayer persistence/reconnect. */
  readonly matchId?: string;
  /** Creation timestamp */
  readonly createdAt: string;
  /** Last update timestamp */
  readonly updatedAt: string;
  /** Game configuration */
  readonly config: IGameConfig;
  /** Participating units */
  readonly units: readonly IGameUnit[];
  /** All events in sequence order */
  readonly events: readonly IGameEvent[];
  /** Current derived state */
  readonly currentState: IGameState;
  /** Network host peer id for P2P sessions; absent/null for local sessions */
  readonly hostPeerId?: string | null;
  /** Network guest peer id for P2P sessions; absent/null until joined */
  readonly guestPeerId?: string | null;
  /** Peer id that controls each side in networked sessions */
  readonly sideOwners?: Readonly<SideRecord<string>> | null;
}

/**
 * The part of a session that combat rules read and append events to. The
 * simulation runner has only this: its state is its own, not a fold of its
 * log, so it must never be usable where a whole session is stored or replayed.
 */
export type ICombatLog = Partial<IGameSession> &
  Pick<IGameSession, 'config' | 'currentState' | 'events' | 'id'>;
