/**
 * ProtoMech Combat State
 *
 * Per-unit combat state for ProtoMechs, kept separate from construction
 * `IProtoMechUnit`. It is the `proto` combat-state envelope seeded from
 * `protoMechInit`. Live armor, structure, destroyed locations and pilot wounds
 * are reduced onto the unit state from events; this envelope holds only what
 * the unit state has no place for: criticals and wing hits
 * (`../gameState/protoMechCombatStateUpdates.ts`).
 */

import {
  ProtoChassis,
  type ProtoLocation,
} from '@/types/unit/ProtoMechInterfaces';

// =============================================================================
// Per-location combat slots
// =============================================================================

/**
 * Armor / structure value slot for a single proto location. Partial so a
 * ProtoMech can omit locations it does not have: a quad has no arms and keeps
 * one Legs location, and the main gun exists only when fitted
 * (`ProtoMek.java:107,786-788` at pinned MegaMek). Front/Rear Legs keys are
 * not a MegaMek location; `isSupportedProtoMechDamageState` rejects them.
 */
export type ProtoLocationSlotMap = Partial<Record<ProtoLocation, number>>;

// =============================================================================
// Combat state
// =============================================================================

/**
 * Proto combat state carried for the duration of a battle.
 *
 * - `armorByLocation` / `structureByLocation` hold Head, Torso, Legs, both
 *   arms (not on a quad) and Main Gun (only when `hasMainGun`).
 * - Weapon-hit resolution reads this only as the initial seed. Per pinned
 *   MegaMek a destroyed Head does not destroy the ProtoMech; the Torso
 *   (structure 0 or a 3rd critical) or pilot death does
 *   (`ProtoMek.java:745-757`, `TWGameManager.java:21128-21154`). There is no
 *   engine critical or crit-12 pilot kill on a ProtoMech.
 * - The `pilotWounded`, `engineHits`, `mpPenalty`, `immobilized`,
 *   `mainGunRemoved`, `destroyed` and `destructionCause` fields are not
 *   written by weapon-hit resolution; the unit state's `pilotWounds`,
 *   `destroyedLocations`, `destroyed` and `destructionCause` are
 *   authoritative.
 */
export interface IProtoMechCombatState {
  readonly unitId: string;
  readonly chassisType: ProtoChassis;
  /** True when the proto has a MainGun location. Mirrors `IProtoMechUnit.hasMainGun`. */
  readonly hasMainGun: boolean;
  /** Armor remaining per proto location. */
  readonly armorByLocation: ProtoLocationSlotMap;
  /** Internal structure remaining per proto location. */
  readonly structureByLocation: ProtoLocationSlotMap;
  /** Locations whose structure has reached 0. */
  readonly destroyedLocations: readonly ProtoLocation[];
  /** Criticals recorded per location. Read them with `protoCriticals`. */
  readonly critsHit?: ProtoLocationSlotMap;
  /** Near misses on a glider, each of which costs it 1 MP. */
  readonly wingHits?: number;
  /**
   * The torso's hittable equipment in the order of the unit file, by weapon id
   * or by equipment name: what a torso critical may destroy
   * (`ProtoMek.java:216-229`).
   */
  readonly torsoMounts?: readonly string[];
  readonly hasMyomerBooster?: true;
  readonly hasPartialWing?: true;
  readonly meleeSystem?: 'standard' | 'quad';
  /** Seed only; live wounds are the unit state's `pilotWounds`. */
  readonly pilotWounded: boolean;
  /** Seed only; ProtoMechs have no engine critical at pinned MegaMek. */
  readonly engineHits: number;
  /** Effective MP penalty from engine damage (adds to movement modifiers). */
  readonly mpPenalty: number;
  /** True once the proto is immobilized (legs destroyed). Proto may still fire. */
  readonly immobilized: boolean;
  /** True when the main gun weapon has been removed (MainGun location destroyed). */
  readonly mainGunRemoved: boolean;
  /** Altitude in hexes for Glider chassis (0 = grounded, 1-5 = airborne). */
  readonly altitude?: number;
  /** Seed only; the unit state's `destroyed` is authoritative. */
  readonly destroyed: boolean;
  /** Seed only; the unit state's `destructionCause` is authoritative. */
  readonly destructionCause?:
    | 'head_destroyed'
    | 'torso_destroyed'
    | 'engine_destroyed'
    | 'pilot_killed'
    | 'glider_fall';
}

// =============================================================================
// Lookup helpers
// =============================================================================

/**
 * Read armor remaining for a location (returns 0 when the key isn't present).
 */
export function getProtoArmor(
  state: IProtoMechCombatState,
  location: ProtoLocation,
): number {
  return state.armorByLocation[location] ?? 0;
}

/**
 * Read structure remaining for a location (returns 0 when the key isn't present).
 */
export function getProtoStructure(
  state: IProtoMechCombatState,
  location: ProtoLocation,
): number {
  return state.structureByLocation[location] ?? 0;
}

/**
 * True if the initial state carried a key for the location. This reports the
 * data as given; `isSupportedProtoMechDamageState` decides whether the keys
 * match the chassis.
 */
export function protoHasLocation(
  state: IProtoMechCombatState,
  location: ProtoLocation,
): boolean {
  return (
    Object.prototype.hasOwnProperty.call(state.armorByLocation, location) ||
    Object.prototype.hasOwnProperty.call(state.structureByLocation, location)
  );
}

// =============================================================================
// State constructor
// =============================================================================

/**
 * Construction parameters for a fresh proto combat state.
 */
interface ICreateProtoCombatStateParams {
  readonly unitId: string;
  readonly chassisType: ProtoChassis;
  readonly hasMainGun: boolean;
  readonly armorByLocation: ProtoLocationSlotMap;
  readonly structureByLocation: ProtoLocationSlotMap;
  /** Initial altitude (Glider chassis only). Defaults to 0 (grounded). */
  readonly altitude?: number;
  readonly torsoMounts?: readonly string[];
  readonly hasMyomerBooster?: true;
  readonly hasPartialWing?: true;
  readonly meleeSystem?: 'standard' | 'quad';
}

/**
 * Build an initial combat state for a proto. Values are copied, never
 * filled in; `isSupportedProtoMechDamageState` reports whether the maps
 * match the chassis:
 *   - Biped / Glider / Ultraheavy → Head, Torso, Left Arm, Right Arm, Legs, Main Gun?
 *   - Quad → Head, Torso, Legs, Main Gun?
 */
export function createProtoMechCombatState(
  params: ICreateProtoCombatStateParams,
): IProtoMechCombatState {
  return {
    unitId: params.unitId,
    chassisType: params.chassisType,
    hasMainGun: params.hasMainGun,
    armorByLocation: { ...params.armorByLocation },
    structureByLocation: { ...params.structureByLocation },
    destroyedLocations: [],
    pilotWounded: false,
    engineHits: 0,
    mpPenalty: 0,
    immobilized: false,
    mainGunRemoved: false,
    altitude:
      params.chassisType === ProtoChassis.GLIDER
        ? (params.altitude ?? 0)
        : undefined,
    destroyed: false,
    ...(params.torsoMounts?.length ? { torsoMounts: params.torsoMounts } : {}),
    ...(params.hasMyomerBooster ? { hasMyomerBooster: true } : {}),
    ...(params.hasPartialWing ? { hasPartialWing: true } : {}),
    ...(params.meleeSystem ? { meleeSystem: params.meleeSystem } : {}),
  };
}
