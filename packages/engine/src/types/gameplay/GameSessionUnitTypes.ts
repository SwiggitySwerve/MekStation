/**
 * Game session configuration and unit binding types
 */

import type { CustomCombatSnapshot } from '@/types/contracts/CustomCombatSnapshot';
import type { CampaignCondition } from '@/types/gameplay/CampaignCondition';
import type { IC3EquipmentMountState } from '@/utils/gameplay/c3Network';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import type { EngineType } from '../construction/EngineType';
import type {
  ICrewSeatSkills,
  MechCrewType,
  PerCrewSeat,
} from '../pilot/MechCrewType';
import type { SPAUnitType } from '../pilot/SPADesignation';
import type { AerospaceArc } from '../unit/AerospaceArcTypes';
import type { GroundMotionType } from '../unit/BaseUnitInterfaces';
import type { TurretType } from '../unit/VehicleInterfaces';
import type { IAmmoConstructionData } from './AmmoTypes';
import type { ICrewFatigue } from './CrewFatigue';
import type { IEnvironmentalConditions } from './EnvironmentalConditions';
import type { FogDetail } from './FogView';
import type { GameSide } from './GameSessionCoreTypes';
import type { IPlaceAboard, IUnitGameState } from './GameSessionStateTypes';
import type {
  IHexCoordinate,
  MovementMotiveMode,
  RangeBracket,
} from './HexGridInterfaces';
import type { RecordedHouseRules } from './HouseRules';
import type { ISmallUnitWeaponFacts } from './SmallUnitWeaponTypes';
import type { VehicleArmorLocation } from './VehicleCombatInterfaces';

// Game Configuration
// =============================================================================

/**
 * Game configuration.
 */
export interface IGameConfig {
  /** Required only for development producer 3. Historical logs have no block. */
  readonly houseRules?: RecordedHouseRules;
  /** Map size (radius) */
  readonly mapRadius: number;
  /** Turn limit (0 = no limit) */
  readonly turnLimit: number;
  /** Victory conditions */
  readonly victoryConditions: readonly string[];
  /** Optional rules enabled */
  readonly optionalRules: readonly string[];
  /** Raw native game option; absence must not imply active DNI. */
  readonly neuralInterfaceMode?: string | null;
  /** Double-blind tactical visibility mode for multiplayer/fog-aware UIs. */
  readonly fogOfWar?: boolean;
  /** With hidden information: the most a side learns of an enemy unit. Absent: all. */
  readonly fogDetail?: FogDetail;
  /** How far from the middle row each side starts. Absent: the usual rows. */
  readonly deployRow?: number;
  /** Environmental conditions (default: standard daylight, 1.0g, etc.) */
  readonly environmentalConditions?: IEnvironmentalConditions;
  /**
   * Encounter that launched this session. Always populated when the
   * session originated from `EncounterService.launchEncounter`.
   * Null/undefined for the quick-play / SimulationRunner flows that
   * bypass that path.
   */
  readonly encounterId?: string | null;
  /**
   * Campaign this session belongs to. Populated for campaign-launched
   * encounters; null for standalone quick-play / handcrafted encounters.
   */
  readonly campaignId?: string | null;
  /**
   * Campaign contract this session resolves. Populated when the encounter
   * was generated from a contract. Null for standalone encounters.
   */
  readonly contractId?: string | null;
  /**
   * Scenario instance this session represents. Populated when scenario
   * generation produced the encounter. Null for handcrafted encounters.
   */
  readonly scenarioId?: string | null;
  /**
   * The Forced Withdrawal optional rule. When `true`, an end-of-phase
   * check withdraws any unit — player or bot — whose side `battleMorale`
   * is `BROKEN` or worse, or that is crippled (a vital-component critical,
   * or more than 50% internal-structure loss). Omitted means `false`:
   * units fight to destruction.
   */
  readonly forcedWithdrawal?: boolean;
  /**
   * The resolved PRNG seed this session's dice + AI random were derived
   * from, persisted so recovery can re-seed deterministically from
   * position zero. `runToCompletion` always stamps its resolved
   * `this.seed`; the interactive constructor stamps the optional trailing
   * constructor arg only when a caller supplies one — direct constructions
   * that omit it (MP, most tests) persist no seed.
   */
  readonly seed?: number | null;
}

export interface IVehicleCriticalAvailabilityProfile {
  /**
   * Vehicle locations with represented target weapon mounts, including weapons
   * that are already unavailable for weapon-jam/destroyed critical entries.
   * Stabilizer criticals use this as mount-presence evidence.
   */
  readonly weaponLocations?: readonly VehicleArmorLocation[];
  /** Count of represented target weapon mounts by vehicle location. */
  readonly weaponLocationCounts?: Partial<Record<string, number>>;
  /** Vehicle locations with represented weapons that can jam. */
  readonly jammableWeaponLocations?: readonly VehicleArmorLocation[];
  /** Count of represented target weapons that can jam by vehicle location. */
  readonly jammableWeaponLocationCounts?: Partial<Record<string, number>>;
  /** Vehicle locations with represented weapons that can be destroyed. */
  readonly destroyableWeaponLocations?: readonly VehicleArmorLocation[];
  /** Count of represented target weapons that can be destroyed by location. */
  readonly destroyableWeaponLocationCounts?: Partial<Record<string, number>>;
  /** The guns at each location, the highest Battle Value first. */
  readonly weaponsByLocation?: Partial<
    Record<string, readonly { readonly id: string; readonly name: string }[]>
  >;
  /** True/false only when scenario construction can prove loaded cargo state. */
  readonly cargoLoaded?: boolean;
  /** Locations whose weapon stabilizer critical has already been represented. */
  readonly stabilizerHitLocations?: readonly VehicleArmorLocation[];
}

export interface IInitiativeEquipmentProfile {
  /**
   * Tons of working communications equipment in Default mode. This must be
   * represented explicitly so command-looking names do not imply HQ initiative.
   */
  readonly workingCommunicationsTonnage?: number;
  /** Communications mode for the represented working gear. */
  readonly communicationsMode?: string;
  /** Command-console cockpit label from construction data. */
  readonly cockpitType?: string;
  /**
   * Exact official command-console producer equipment IDs represented on the
   * unit. These are evidence for catalog hydration only; command initiative
   * eligibility still comes from cockpitType plus crew/weight gates.
   */
  readonly commandConsoleProducerEquipmentIds?: readonly string[];
  /** True when the command-console crew slot is active and eligible. */
  readonly commandConsoleCrewActive?: boolean;
  /** Chassis mass/class evidence for heavy-or-larger command console gating. */
  readonly tonnage?: number;
  readonly weightClass?: string;
  /** Construction unit type and fire-control gate for IndustrialMek handling. */
  readonly unitType?: string;
  readonly hasAdvancedFireControl?: boolean;
}

/** One weapon's damage and reach, recorded when the battle opens. */
export interface IWeaponFirepower {
  /** The most it can deal, as MegaMek counts it for a crippled unit. */
  readonly damage: number;
  readonly longRange: number;
  /** The ammunition it draws on; absent when it needs none. */
  readonly ammoType?: string;
  /**
   * An aircraft's gun only: its name and the arc it is mounted in, which a
   * weapon critical needs to pick and explode it.
   */
  readonly name?: string;
  readonly arc?: AerospaceArc;
}

/**
 * Unit participating in a game.
 */
export interface IGameUnit {
  /** Development opening only. Construction values below remain full maxima. */
  readonly campaignCondition?: CampaignCondition;
  /**
   * The turn this unit joins the battle; absent for one there from the start.
   * Recorded openings only. Owner: `utils/gameplay/reinforcements.ts`.
   */
  readonly arrivesOnTurn?: number;
  /**
   * Set for a unit that fights on a player's side but is the computer's to
   * play. Recorded openings only. Owner: `utils/gameplay/computerPlayed.ts`.
   */
  readonly playedBy?: 'computer';
  /**
   * Where this unit starts when its usual start hex is impossible for it; absent
   * when it is not, and in every battle recorded before this. Recorded openings
   * only. Owner: `utils/gameplay/startHexes.ts`.
   */
  readonly startHex?: IHexCoordinate;
  /**
   * The vehicle this unit is to start in. Only asked for, never recorded: the
   * opening answers with `aboard`. Owner: `transport/startAboard.ts`.
   */
  readonly startAboard?: string;
  /**
   * Its place in the vehicle it starts in; absent for one that starts on the
   * map. Recorded openings only. Owner: `transport/startAboard.ts`.
   */
  readonly aboard?: IPlaceAboard;
  /** Set only by a campaign with fatigue on (`CrewFatigue.ts`). */
  readonly crewFatigue?: ICrewFatigue;
  /** Unit ID */
  readonly id: string;
  /** Unit name */
  readonly name: string;
  /**
   * The design alone, where `name` also tells the pilot. Set for display only
   * and never recorded. Owner: `components/gameplay/unitDesignNames.ts`.
   */
  readonly designName?: string;
  /** Which side this unit belongs to */
  readonly side: GameSide;
  /** Unit reference (ID from unit database) */
  readonly unitRef: string;
  /**
   * Detached, validated custom construction recorded at launch.
   * Recovery and rewind prefer this snapshot over the mutable library.
   * Omitted for canonical units and legacy histories that never recorded
   * construction. Present invalid snapshots must refuse recovery.
   * `id` on the snapshot is the source `unitRef`, not this game-instance
   * `id`.
   */
  readonly customUnitDefinition?: CustomCombatSnapshot;
  /** Pilot reference (ID from pilot database, or inline statblock) */
  readonly pilotRef: string;
  /** Pilot skills */
  readonly gunnery: number;
  readonly piloting: number;
  /**
   * Each seat's own skills, for a 'Mech with a `crewType`. Absent when the
   * whole crew has the two above, as in every battle recorded before this.
   */
  readonly crewSkills?: PerCrewSeat<ICrewSeatSkills>;
  /** Canonical Special Piloting Ability ids carried by this unit's pilot. */
  readonly pilotSpas?: readonly string[];
  /**
   * Rules-level chassis/squad motive mode copied from the adapted unit.
   * Physical projections use this to mirror MegaMek movement-mode gates
   * such as WiGE/hover charge eligibility instead of treating every
   * represented vehicle alike.
   */
  readonly movementMode?: MovementMotiveMode;
  /**
   * Represented construction gyro type. Movement and PSR projection use this
   * for variant-specific destroyed thresholds such as heavy-duty gyros.
   */
  readonly gyroType?: string;
  /** Set only for the cockpits that change a piloting roll (`cockpitPilotingModifiers`). */
  readonly cockpitType?: string;
  /**
   * Unit mass in tons, projected into combat state for source-backed rules
   * that compare unit load against terrain or equipment thresholds.
   */
  readonly tonnage?: number;
  /** Total heat sinks on unit (default: 10 if not provided) */
  readonly heatSinks?: number;
  /**
   * Heat-sink rating.
   * - `'single'` → 1 dissipation per sink (default when omitted)
   * - `'double'` → 2 dissipation per sink (IS or Clan DHS)
   *
   * Destroyed sinks in `IComponentDamageState.heatSinksDestroyed` are
   * also debited at this rating (a destroyed DHS loses 2 dissipation).
   */
  readonly heatSinkType?: 'single' | 'double';
  /**
   * Triple-strength myomer construction flag. When true, physical damage
   * helpers double effective weight once the unit reaches heat 9+.
   */
  readonly hasTSM?: boolean;
  readonly hasIndustrialTSM?: IUnitGameState['hasIndustrialTSM'];
  readonly hasIndustrialStructure?: IUnitGameState['hasIndustrialStructure'];
  readonly standsWithoutHeat?: IUnitGameState['standsWithoutHeat'];
  readonly structureTypeByLocation?: IUnitGameState['structureTypeByLocation'];
  readonly unlikeLegsModifier?: IUnitGameState['unlikeLegsModifier'];
  /** MASC construction flag; active use is represented separately. */
  readonly hasMASC?: boolean;
  /** Supercharger construction flag; active use is represented separately. */
  readonly hasSupercharger?: boolean;
  /** Drone operating system installed; EMP effects apply a source-backed +2 roll modifier. */
  readonly hasDroneOS?: boolean;
  /**
   * Mounted Targeting Computer projected from catalog/full-unit equipment.
   * Kept separate from pilot SPA state such as Triple-Core Processor.
   */
  readonly targetingComputerEquipment?: boolean;
  /** MASC active for the current movement declaration. */
  readonly activeMASC?: boolean;
  /** Supercharger active for the current movement declaration. */
  readonly activeSupercharger?: boolean;
  /** Consecutive previous turns of MASC use, for source-backed failure TNs. */
  readonly mascTurnsUsed?: number;
  /** Consecutive previous turns of Supercharger use, for source-backed failure TNs. */
  readonly superchargerTurnsUsed?: number;
  /** Source-backed MASC failure-level decay marker copied into combat state. */
  readonly mascFailureLevelIncreasedLastTurn?: boolean;
  /** Source-backed Supercharger failure-level decay marker copied into combat state. */
  readonly superchargerFailureLevelIncreasedLastTurn?: boolean;
  /** Pilot SPA ids copied into combat state for modifier resolution. */
  readonly abilities?: readonly string[];
  /**
   * Explicit represented neural-interface state for VDNI/BVDNI/TCP effects.
   * Undefined preserves legacy implicit-active fixtures; false models a pilot
   * whose implant exists but is not jacked into the unit for this combat state.
   */
  readonly neuralInterfaceActive?: boolean;
  /** Verified mounted F_DNI_COCKPIT_MOD hardware, independent of pilot implants. */
  readonly hasDNICockpitMod?: boolean;
  /** Source-backed Edge points copied into combat state for SPA triggers. */
  readonly edgePointsRemaining?: number;
  /**
   * Source-backed RPG Toughness numeric crew value copied into combat state
   * for consciousness checks. Ability aliases named "toughness" do not imply
   * this value.
   */
  readonly pilotToughness?: number;
  /** SPA designation fields copied into combat state for to-hit resolution. */
  readonly designatedWeaponType?: string;
  readonly designatedWeaponCategory?: string;
  readonly designatedTargetId?: string;
  readonly designatedRangeBracket?: RangeBracket;
  readonly designatedEnvironment?: string;
  /** The gun Sandblaster was taken for; a pilot may be a specialist in another. */
  readonly designatedClusterWeaponType?: string;
  /** The kind of unit Human TRO was taken for. */
  readonly designatedUnitType?: SPAUnitType;
  /** Unit and weapon quirk ids copied into combat state for modifier resolution. */
  readonly unitQuirks?: readonly string[];
  /** Set on the unit whose pilot leads the force and rolls its initiative. */
  readonly commandsForce?: true;
  /** Set on a Clan unit with Improved Sensors, which reach a hex farther. */
  readonly clanSensors?: true;
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
  /**
   * Explicit source-backed per-unit HQ initiative bonus. MegaMek takes the
   * best HQ/quirk bonus across the force rather than stacking them.
   */
  readonly initiativeHQBonus?: number;
  /**
   * Explicit source-backed command initiative bonus, such as a qualifying
   * cockpit command console or active tech officer. This stacks with the
   * best HQ/quirk force bonus.
   */
  readonly initiativeCommandBonus?: number;
  /**
   * Represented source-backed equipment context used to derive HQ and command
   * initiative bonuses. Unlike `initiativeHQBonus`/`initiativeCommandBonus`,
   * this proves the eligibility gates instead of passing a precomputed value.
   */
  readonly initiativeEquipment?: IInitiativeEquipmentProfile;
  /**
   * Mounted C3 equipment projected from catalog/full-unit data. Session
   * creation may form only conservative unambiguous C3/C3i networks from this
   * state; ambiguous or oversized groups require explicit session authoring.
   */
  readonly c3Equipment?: readonly IC3EquipmentMountState[];
  /**
   * Mounted weapon location by runtime weapon id. Optional so legacy setup
   * paths keep working; hydrated runners and adapters populate it for physical
   * arm-fired legality checks.
   */
  readonly weaponLocationById?: Readonly<Record<string, string>>;
  /** Launchers with an Apollo fire control system. */
  readonly apolloWeaponIds?: readonly string[];
  /** What each weapon is worth to the crippled rule, by weapon id. */
  readonly weaponFirepowerById?: Readonly<Record<string, IWeaponFirepower>>;
  /** How a platoon or a squad fires each weapon, by weapon id. */
  readonly smallUnitWeaponsById?: Readonly<
    Record<string, ISmallUnitWeaponFacts>
  >;
  /** Mounted equipment the rules read from the unit's battle state. */
  readonly partialWingJumpBonus?: IUnitGameState['partialWingJumpBonus'];
  readonly leftLegHasTalons?: IUnitGameState['leftLegHasTalons'];
  readonly rightLegHasTalons?: IUnitGameState['rightLegHasTalons'];
  readonly leftArmHasTalons?: IUnitGameState['leftArmHasTalons'];
  readonly rightArmHasTalons?: IUnitGameState['rightArmHasTalons'];
  readonly leftArmHasClaw?: IUnitGameState['leftArmHasClaw'];
  readonly rightArmHasClaw?: IUnitGameState['rightArmHasClaw'];
  readonly nonFusionEngine?: IUnitGameState['nonFusionEngine'];
  readonly hasStealthArmor?: IUnitGameState['hasStealthArmor'];
  readonly hasBlueShield?: IUnitGameState['hasBlueShield'];
  readonly hasRadicalHeatSinks?: IUnitGameState['hasRadicalHeatSinks'];
  readonly hasSearchlight?: IUnitGameState['hasSearchlight'];
  readonly terrainGear?: IUnitGameState['terrainGear'];
  readonly airSeal?: IUnitGameState['airSeal'];
  readonly troopRooms?: IUnitGameState['troopRooms'];
  readonly transportMass?: IUnitGameState['transportMass'];
  readonly capacitorWeaponIds?: IUnitGameState['capacitorWeaponIds'];
  readonly ecmSuites?: IUnitGameState['ecmSuites'];
  readonly activeProbes?: IUnitGameState['activeProbes'];
  readonly mineDispensers?: IUnitGameState['mineDispensers'];
  /** The mode a convertible unit starts the battle in. */
  readonly conversionMode?: IUnitGameState['conversionMode'];
  /**
   * Ammo bin construction data (one entry per ton of ammo carried).
   * When present, `createGameSession` seeds this unit's `ammoState` so
   * the attack resolver can consume bins per fire. When absent, the
   * unit has zero ammo bins; any ammo-consuming weapon fire will emit
   * `AttackInvalid { reason: 'OutOfAmmo' }`. Producers (e.g.,
   * `InteractiveSession`) populate this from catalog / construction
   * data.
   */
  readonly ammoConstruction?: readonly IAmmoConstructionData[];
  /**
   * Optional catalog-hydrated critical-slot manifest for interactive combat.
   * Synthetic fixtures can omit it and keep the legacy default manifest.
   */
  readonly criticalSlotManifest?: CriticalSlotManifest;
  /**
   * Optional per-location armor type projected into combat state. Producers
   * may supply a single uniform armor type across all locations or a richer
   * per-location map; missing keys behave as standard armor.
   */
  readonly armorTypeByLocation?: Readonly<Record<string, string>>;
  /**
   * Optional per-location armor points seeded into combat state at
   * GameCreated. Producers (`InteractiveSession` / `GameEngine.runToCompletion`
   * via `gameUnitsWithAdaptedCombatSeeds`) copy the adapted unit's catalog
   * armor here so `createInitialUnitState` seeds `IUnitGameState.armor` with
   * real values — the legacy empty map made every BattleMech location read 0
   * armor and let any penetrating hit destroy the location instantly, while
   * vehicles/aero/protos/BA already seeded through their `*Init` blocks.
   * Rear torso keys use the `<location>_rear` form. Missing preserves the
   * legacy synthetic-fixture behavior (empty map).
   */
  readonly armorByLocation?: Readonly<Record<string, number>>;
  /**
   * Optional per-location internal structure seeded into combat state at
   * GameCreated alongside `armorByLocation`. Also seeds
   * `startingInternalStructure` so the retreat trigger's structure-loss
   * ratio reads real starting values.
   */
  readonly structureByLocation?: Readonly<Record<string, number>>;
  /**
   * Per-location ammo explosion containment projected from construction data
   * into interactive game sessions. Missing keys mean no CASE protection.
   */
  readonly caseProtection?: Readonly<Record<string, 'case' | 'case_ii'>>;
  readonly autoEject?: IUnitGameState['autoEject'];
  /**
   * Construction-side `UnitType` (BattleMech / Aerospace / Infantry / Battle
   * Armor / ProtoMech / Vehicle / etc.). `createInitialUnitState` branches
   * on this value to seed `IUnitGameState.combatState` via the matching
   * per-type factory.
   *
   * Optional for backward compatibility: legacy callers (existing fixtures,
   * tests, lobby builders that haven't been updated) leave it `undefined`,
   * which behaves exactly like the prior mech-only path (no `combatState`
   * envelope, mech tokens render). New callers wiring aerospace / proto /
   * infantry / BA units MUST set both `unitType` AND the matching per-type
   * construction inputs below — the init-time assertion will throw otherwise.
   */
  readonly unitType?: import('@/types/unit/BattleMechInterfaces').UnitType;
  /**
   * Optional construction movement/motion mode copied into combat state for
   * targetability branches that need VTOL/WIGE-like airborne behavior without
   * widening top-level UnitType.
   */
  readonly motionType?: string;
  /**
   * Optional BattleMech chassis posture copied into combat state for physical
   * legality gates. Undefined preserves legacy synthetic biped fixtures.
   */
  readonly isQuad?: boolean;
  /**
   * Optional BattleMech Tripod configuration copied into combat state for
   * tripod hit-location tables and leg rules (MegaMek 48fcb2f64 `TripodMek.java:111-113`).
   */
  readonly isTripod?: boolean;
  /** A 'Mech's crew of several people; absent means one pilot. */
  readonly crewType?: MechCrewType;
  /**
   * Optional arm-posture state copied into combat state. Explicit true blocks
   * source-backed push declarations with rear-flipped arms.
   */
  readonly armsFlipped?: boolean;
  /**
   * Optional swarm-attack state copied into combat state. Explicit true blocks
   * source-backed physical target declarations against this unit.
   */
  readonly isSwarming?: boolean;
  /**
   * Optional death-from-above attack state copied into combat state. Explicit
   * true blocks source-backed physical target declarations against this unit.
   */
  readonly isMakingDFA?: boolean;
  /**
   * Optional displacement attack state copied into combat state. Explicit true
   * blocks source-backed charge/DFA target declarations against this unit.
   */
  readonly isMakingDisplacementAttack?: boolean;
  /**
   * Optional push lifecycle state copied into combat state. Push declarations
   * use this plus `displacementAttackTargetId` to distinguish counter-pushes.
   */
  readonly isPushing?: boolean;
  /**
   * Optional target id of this unit's active displacement attack. Push legality
   * allows counter-pushes only when this id points at the new attacker.
   */
  readonly displacementAttackTargetId?: string;
  /**
   * Optional attacker id whose charge/DFA/push displacement currently targets
   * this unit. Charge/DFA reject when another attacker already owns it.
   */
  readonly targetedByDisplacementAttackerId?: string;
  /**
   * Optional airborne state copied into combat state. Explicit true blocks
   * source-backed physical target declarations against this unit.
   */
  readonly isAirborne?: boolean;
  /**
   * Optional building occupancy identifier copied into combat state. Explicit
   * ids allow source-backed physical target declarations only from the same
   * building.
   */
  readonly occupiedBuildingId?: string;
  /**
   * Optional evasion state copied into combat state. Explicit true blocks
   * source-backed physical attack declarations by this unit.
   */
  readonly isEvading?: boolean;
  /**
   * Optional source-backed target evasion to-hit bonus copied into combat
   * state. Undefined keeps the normal +1 for explicit evading targets.
   */
  readonly evasionBonus?: number;
  /**
   * Optional current-turn sprint state copied into combat state. Declared
   * TacOps Sprint sets this state for target-sprinted to-hit relief and
   * sprinting-attacker invalidation.
   */
  readonly sprintedThisTurn?: boolean;
  /**
   * Optional end-of-turn cargo interaction state copied into combat state.
   * Explicit true blocks source-backed physical attack declarations by this
   * unit while it is loading or unloading cargo.
   */
  readonly isLoadingOrUnloadingCargo?: boolean;
  /**
   * Optional represented carried-cargo state copied into combat state.
   * MegaMek blocks arm-dependent physical attacks when cargo occupies the
   * required hand/arm; undefined preserves fixtures without object-carry
   * lifecycle state.
   */
  readonly leftArmCarryingCargo?: boolean;
  readonly rightArmCarryingCargo?: boolean;
  /**
   * Optional board identity copied into combat state. When both attacker and
   * target provide explicit ids, source-backed physical declarations require
   * them to match.
   */
  readonly boardId?: string;
  /**
   * Per-type construction inputs consumed by `createInitialUnitState` to
   * build `combatState` via `create{Type}CombatState` factories. Each block
   * is OPTIONAL at the type level so the legacy mech-only call path stays
   * compile-clean; the init-time assertion enforces presence at runtime
   * when `unitType` is one of the four supported per-type discriminants.
   */
  readonly aerospaceInit?: {
    readonly maxSI: number;
    readonly armorByArc: import('@/utils/gameplay/aerospace/state').IAerospaceArcArmor;
    readonly heatSinks: number;
    readonly fuelPoints: number;
    /** A conventional fighter without a fusion engine burns half. */
    readonly fuelRate?: 0 | 0.5;
    readonly safeThrust: number;
    readonly maxThrust: number;
    /** Initial altitude band; defaults to `1` (airborne) when omitted. */
    readonly altitude?: number;
    /** Velocity entering the first turn; defaults to 0. */
    readonly currentVelocity?: number;
    /** Velocity after initial thrust planning; defaults to currentVelocity. */
    readonly nextVelocity?: number;
    /** Initial aerospace lifecycle state; defaults from altitude. */
    readonly airborneState?: import('@/utils/gameplay/aerospace/state').AerospaceAirborneState;
    /** Dogfight opponent if the scenario starts mid-engagement. */
    readonly dogfightWith?: string;
    /** A small craft that hovers instead of flying forwards. */
    readonly spheroid?: true;
    /** A conventional fighter that can take off and land straight up. */
    readonly vstol?: true;
    /** A support aircraft that needs a short runway only. */
    readonly stol?: true;
    /** Bombs it can be loaded with; absent for none. */
    readonly bombCapacity?: number;
    /** Bombs its bomb bay holds; absent without the quirk for it. */
    readonly bayCapacity?: number;
  };
  readonly infantryInit?: import('@/types/unit/PersonnelInterfaces').IInfantry;
  /**
   * Altitude at the start of a squad or platoon that may land: 1 flying.
   * Absent in a battle recorded before it, and for units that cannot land.
   */
  readonly infantryAltitude?: number;
  readonly protoMechInit?: {
    readonly chassisType: import('@/types/unit/ProtoMechInterfaces').ProtoChassis;
    readonly hasMainGun: boolean;
    readonly armorByLocation: import('@/utils/gameplay/protomech/state').ProtoLocationSlotMap;
    readonly structureByLocation: import('@/utils/gameplay/protomech/state').ProtoLocationSlotMap;
    readonly altitude?: number;
    /** What a torso critical can hit; see `IProtoMechCombatState`. */
    readonly torsoMounts?: readonly string[];
    readonly hasMyomerBooster?: true;
    readonly hasPartialWing?: true;
    readonly meleeSystem?: 'standard' | 'quad';
    readonly dischargeArmor?: true;
  };
  readonly battleArmorInit?: {
    readonly squadSize: number;
    readonly armorPointsPerTrooper: number;
    readonly stealthKind?: import('./BattleArmorCombatInterfaces').BattleArmorStealthKind;
    readonly hasCamoSystem?: boolean;
    readonly hasMagneticClamp?: boolean;
    readonly hasVibroClaws?: boolean;
    readonly vibroClawCount?: number;
    /** Set only for squads that have them; see `IBattleArmorCombatState`. */
    readonly hasMyomerBooster?: true;
    readonly hasBodyLauncher?: true;
    readonly cannotClimbLegs?: true;
    readonly hasMagneticClaws?: true;
    /** The squad has jump MP, so it flies clear of a host downed in the air. */
    readonly flies?: true;
    readonly swarmDamage?: {
      readonly perTrooper: number;
      readonly flat: number;
    };
    readonly jumpsOnBooster?: true;
    readonly fireResistant?: true;
    readonly motion?: 'vtol' | 'umu';
  };
  readonly vehicleInit?: {
    readonly motionType: GroundMotionType;
    readonly turretType?: TurretType;
    readonly engineType?: EngineType | string | number;
    readonly originalCruiseMP: number;
    readonly armor: Partial<Record<VehicleArmorLocation, number>>;
    readonly structure: Partial<Record<VehicleArmorLocation, number>>;
    readonly altitude?: number;
    /** Carries an armored motive system. */
    readonly armoredMotiveSystem?: true;
    /** A support vehicle whose armor has a barrier rating (BAR) under 5. */
    readonly thinArmor?: true;
    /** Mounts CASE, which a vehicle has once, in its body. */
    readonly hasCase?: true;
    readonly criticalAvailability?: IVehicleCriticalAvailabilityProfile;
  };
}
