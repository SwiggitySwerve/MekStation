/**
 * Unit Combat State
 *
 * Persistent per-unit combat state maintained ALONGSIDE construction state
 * (never inside it). The campaign layer reads/writes this after each
 * battle to track armor / structure / ammo / component damage carried
 * forward between scenarios.
 *
 * Construction state defines what the unit *was built with*; combat state
 * defines what it *currently has* after wear and tear. Repair flows
 * eventually return combat state toward construction state.
 *
 * @module types/campaign/UnitCombatState
 */

import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';
import type { MechCrewType } from '@/types/pilot/MechCrewType';

import type { CampaignPersonnelRole } from './enums/CampaignPersonnelRole';

/**
 * A single component destroyed by a critical hit during combat.
 *
 * `destroyedAt` carries the `matchId` that destroyed the component so we
 * can dedupe on idempotent re-application of the same outcome and so
 * later salvage/repair flows know when each piece broke.
 */
export interface IDestroyedComponent {
  /** Location code (e.g., 'CT', 'LT', 'RA'). */
  readonly location: string;
  /** Slot index inside the location (0-based). */
  readonly slot: number;
  /** Component category (e.g., 'engine', 'gyro', 'weapon', 'ammo'). */
  readonly componentType: string;
  /** Component name (e.g., 'Medium Laser', 'Gyro'). */
  readonly name: string;
  /** Match id that destroyed this component (for dedupe / audit). */
  readonly destroyedAt: string;
  /**
   * The critical hits this part has taken, which its next battle starts with.
   * Older records name the part alone, so no battle can place that damage.
   */
  readonly hits?: readonly CarriedCriticalHit[];
}

/**
 * Persisted post-battle combat state for one unit.
 *
 * All numeric maps are keyed by location string ('LT', 'CT', etc.) and
 * carry the *current* value (post-damage). Ammo map is keyed by ammo bin
 * id (not weapon name) and carries remaining rounds.
 */
export interface IUnitCombatState {
  /** Unit id this state describes (matches `IGameUnit.id`). */
  readonly unitId: string;
  /** Current armor remaining per location. */
  readonly currentArmorPerLocation: Readonly<Record<string, number>>;
  /** Current internal structure remaining per location. */
  readonly currentStructurePerLocation: Readonly<Record<string, number>>;
  /**
   * Locations the unit has lost. A limb on this list with structure left was
   * blown off whole (`repair/blownOffLimb.ts`).
   */
  readonly destroyedLocations: readonly string[];
  /** Components destroyed across all battles (deduped by location+slot). */
  readonly destroyedComponents: readonly IDestroyedComponent[];
  /** Heat reading at end of last battle (post heat phase). */
  readonly heatEnd: number;
  /** Ammo remaining per bin id. */
  readonly ammoRemaining: Readonly<Record<string, number>>;
  /** Deployment eligibility flag; isUnitCombatReady also checks CT structure. */
  readonly combatReady: boolean;
  /**
   * Marks a destroyed unit that was brought off the field with its frame
   * whole, so the workshop can repair it. A record without it that cannot
   * fight is written off, as every destroyed unit was in older saves.
   */
  readonly wreckRecovered?: true;
  /** True for a wreck left on a field the enemy held. Rules: repair/RULES.md. */
  readonly leftOnField?: true;
  /** Match id of the most recent applied outcome (null if untouched). */
  readonly lastCombatOutcomeId: string | null;
  /** ISO-8601 timestamp of last update (null if untouched). */
  readonly lastUpdated: string | null;
}

/**
 * Initial unit combat state. Produced once when a unit first enters the
 * campaign and used as the baseline for all subsequent damage merges.
 *
 * Caller must provide `armorPerLocation` / `structurePerLocation` from
 * the unit's construction data — combat state does NOT introspect
 * construction. `ammoPerBin` is optional; defaults to an empty record
 * (units without ammo bins).
 */
export function createInitialCombatState(params: {
  readonly unitId: string;
  readonly armorPerLocation: Readonly<Record<string, number>>;
  readonly structurePerLocation: Readonly<Record<string, number>>;
  readonly ammoPerBin?: Readonly<Record<string, number>>;
}): IUnitCombatState {
  return {
    unitId: params.unitId,
    currentArmorPerLocation: { ...params.armorPerLocation },
    currentStructurePerLocation: { ...params.structurePerLocation },
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: { ...(params.ammoPerBin ?? {}) },
    combatReady: true,
    lastCombatOutcomeId: null,
    lastUpdated: null,
  };
}

/**
 * What the unit's design costs new, before the campaign's price settings, and
 * the technology those settings read. Kept with the limits because a battle is
 * applied where unit files cannot be read.
 */
export interface IUnitNewPrice {
  readonly cBills: number;
  readonly techBase?: string;
  readonly techBaseMode?: string;
  /** Which group prices it (`priceGroups.ts`); absent in older saves. */
  readonly priceGroup?: string;
  /**
   * C-bills, before the price settings, for one of each part priced by this
   * unit, keyed by part id. Absent in older saves.
   */
  readonly partPrices?: Readonly<Record<string, number>>;
  /**
   * The part name of a 'Mech's own engine (`ratedEngine.ts`). Absent in older
   * saves until a load fills it, and when the design does not give a rating.
   */
  readonly enginePart?: string;
  /**
   * What stores call a 'Mech's own gyro, cockpit, frames and armor. Absent in older
   * saves, for which each load reads them again (`knownSpares.ts`).
   */
  readonly spares?: IUnitSpares;
  /**
   * The part name of a squad's own suit (`smallUnitParts.ts`). Absent in older
   * saves until a load fills it.
   */
  readonly suitPart?: string;
  /** Absent in older saves until a load fills it. */
  readonly upkeep?: IUnitUpkeepFacts;
}

/** Part names by `spareSystem.ts`; one the design does not tell is absent. */
export interface IUnitSpares {
  readonly gyro?: string;
  readonly cockpit?: string;
  /** Without the location, which goes in front. */
  readonly frame?: string;
  /** Its armor points. Read again on each load where a save lacks it. */
  readonly armor?: string;
}

/** What a unit's design says about the cost of keeping it. */
export interface IUnitUpkeepFacts {
  readonly tons: number;
  readonly omni?: true;
  /** A conventional fighter, not an aerospace one. */
  readonly conventionalFighter?: true;
  /** Squads of a conventional infantry platoon. */
  readonly squads?: number;
  /** Troopers in a battle armor squad. */
  readonly suits?: number;
  /** A LAM. Absent in older saves. */
  readonly lam?: true;
  /** A 'Mech of industrial structure. Absent in older saves. */
  readonly industrial?: true;
  /** How a conventional platoon moves; a beast as its mount does. */
  readonly infantryMotion?: string;
  /** C-bills a month in peacetime, before the campaign's options. */
  readonly runningCosts?: IUnitRunningCosts;
}

export interface IUnitRunningCosts {
  readonly spareParts: number;
  readonly ammunition: number;
  /** Fuel other than hydrogen. */
  readonly fuel: number;
  /** Tons of hydrogen burnt a month, and tons the unit's own engine makes. */
  readonly hydrogenUsed?: number;
  readonly hydrogenMade?: number;
  /** What the parts-by-technology option multiplies the spare parts by. */
  readonly technology?: IUnitRunningTechnology;
}

/** A design's facts for MekHQ's extended parts modifier. */
export interface IUnitRunningTechnology {
  /** MegaMek's tech rating, when it is E or F and certain. */
  readonly rating?: 'E' | 'F';
  readonly engine?: 'xl' | 'light' | 'standardFusionVehicle';
  readonly clan?: true;
}

/** One mounted item that a failed maintenance check can break. */
export interface IUnitMountedPart {
  readonly location: string;
  /**
   * Its first critical slot, and how many slots in a row are this item. A
   * weapon records one: its `weaponId` names all of them.
   */
  readonly slotIndex: number;
  readonly slotCount: number;
  readonly componentType:
    | 'weapon'
    | 'equipment'
    | 'heat_sink'
    | 'jump_jet'
    | 'actuator'
    // A system is listed slot by slot; the unit has one of each.
    | 'engine'
    | 'gyro'
    | 'sensor'
    | 'life_support'
    | 'cockpit';
  readonly componentName: string;
  readonly weaponId?: string;
  /** The weapon a fire control system or pulse module serves. */
  readonly linkedCriticalWeaponId?: string;
  readonly linkedCriticalWeaponName?: string;
}

/** How many people of each trade a small craft asks for. */
export interface IVesselCrew {
  readonly pilots: number;
  readonly gunners: number;
  /** For communications, medical and similar equipment. */
  readonly crew: number;
}

/**
 * The "full health" reference state for a unit, used by the repair queue
 * builder to diff against current `IUnitCombatState` and emit one ticket
 * per damaged location, destroyed component, and depleted ammo bin.
 *
 * Source of truth: the unit's construction state at deploy time. The
 * builder treats absent locations as "unknown max" (skip diffing) so
 * non-mech / partial-data units don't generate spurious tickets.
 */
export interface IUnitMaxState {
  readonly unitId: string;
  /** Library construction that supplied these limits. Older saves have no proof. */
  readonly designRevision?: {
    readonly unitRef: string;
    readonly version: number;
  };
  /**
   * The campaign copy used to derive these limits. The server digest names
   * the construction. It does not authenticate cached repair numbers.
   */
  readonly assignedCopy?: {
    readonly unitRef: string;
    readonly unitSource: 'canonical' | 'custom';
    /** Custom copies only; a canonical assignment has no library version. */
    readonly sourceVersion?: number;
    readonly digest: string;
  };
  /** Absent on older saves until a load fills it, and when no price is known. */
  readonly newPrice?: IUnitNewPrice;
  /**
   * The trade a person needs to crew the design (`crewTradeOf`). Absent on
   * older saves until a load fills it, and when no trade is known.
   */
  readonly crewRole?: CampaignPersonnelRole;
  /**
   * The design's full crew (`designCrewSize`), a vehicle's only. Absent on
   * older saves until a load fills it, and when it cannot be derived.
   */
  readonly crewSize?: number;
  /**
   * Whom a 'Mech's cockpit seats; null for one pilot. Absent for other units
   * and in older saves, for which it is read again (`knownSeats.ts`).
   */
  readonly mechCrew?: MechCrewType | null;
  /**
   * Whom a small craft seats (`designVesselCrew`); null for a larger vessel.
   * Absent likewise.
   */
  readonly vesselCrew?: IVesselCrew | null;
  /**
   * Field kitchens a vehicle or conventional aircraft mounts
   * (`facilitiesOf`). Absent on other units, and on older saves until a
   * load fills it.
   */
  readonly fieldKitchens?: number;
  /** MASH theatres of the same units and of vessels; absent likewise. */
  readonly mashTheatres?: number;
  /** The design's quirks that the campaign day reads; absent when none. */
  readonly maintenanceQuirks?: readonly string[];
  /**
   * A VTOL's design cruise MP, and an aircraft's design safe thrust, which
   * damage can use up (`whyUnitStaysHome`). Absent on older saves until a
   * load of the assigned copy fills it, and absent means not judged.
   */
  readonly cruiseMP?: number;
  readonly safeThrust?: number;
  /** Safe thrust each engine hit takes: 1 on a small craft; absent means 2. */
  readonly thrustPerEngineHit?: number;
  /** Max armor points per location code (e.g., `LT`, `CT`). */
  readonly maxArmorPerLocation: Readonly<Record<string, number>>;
  /** Max internal structure points per location code. */
  readonly maxStructurePerLocation: Readonly<Record<string, number>>;
  /** Max rounds per ammo bin id. */
  readonly maxAmmoPerBin: Readonly<Record<string, number>>;
  /**
   * The design's mounted items. Only 'Mechs have them; absent on older saves
   * until a load of the assigned copy fills it.
   */
  readonly mountedParts?: readonly IUnitMountedPart[];
}

/**
 * Returns true when the unit can deploy in another battle.
 *
 * Combat-ready requires:
 * - CT structure > 0 (or no CT entry yet — assume intact),
 * - the explicit `combatReady` flag is still true (not flipped by
 *   destruction in a prior battle).
 *
 * Salvage / repair flows can flip `combatReady` back to true once a
 * destroyed unit is rebuilt.
 */
export function isUnitCombatReady(state: IUnitCombatState): boolean {
  return state.combatReady && !centerTorsoLost(state);
}

/** Battles write `center_torso`; hand-made and older records may write `CT`. */
export function isCenterTorso(location: string): boolean {
  return location === 'center_torso' || location === 'CT';
}

/** True when the record says the center torso has no structure left. */
function centerTorsoLost(state: IUnitCombatState): boolean {
  return (
    state.destroyedLocations.some(isCenterTorso) ||
    Object.entries(state.currentStructurePerLocation).some(
      ([location, points]) => isCenterTorso(location) && points <= 0,
    )
  );
}
