/**
 * Live facts for the in-game record sheet and the attack preview.
 *
 * The store's weapon rows and heat-sink counts are derived once when a
 * session is adopted. The sheet must show the unit as it is now, so this
 * adapter folds live unit state into those rows through the shared owners:
 * `mergeLiveAmmoIntoWeaponStatuses` for ammunition, `getLiveWeaponLegality`
 * for destroyed or jammed mounts, `workingHeatSinkCapacity` for dissipation
 * and the `hitLocation` location list and labels. It adds no rule of its own.
 * @spec openspec/specs/record-sheet-export/spec.md
 */

import type {
  CombatLocation,
  IGameUnit,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';

import { BASE_HEAT_SINKS } from '@/simulation/runner/SimulationRunnerConstants';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { workingHeatSinkCapacity } from '@/utils/gameplay/heat';
import {
  getAllLocations,
  getLocationDisplayName,
  getStandardLocations,
} from '@/utils/gameplay/hitLocation';
import { mergeLiveAmmoIntoWeaponStatuses } from '@/utils/gameplay/weaponAmmoDisplay';

import { effectLocationLabel } from './effects/damageEffectHelpers';
import { quadLegAtLocation } from './quadLegLocation';

export function projectRecordSheetWeapons(
  weapons: readonly IWeaponStatus[],
  unitState: IUnitGameState,
): readonly IWeaponStatus[] {
  const rows = mergeLiveAmmoIntoWeaponStatuses(weapons, unitState);
  return rows.map((weapon) => {
    const live = getLiveWeaponLegality(weapon, unitState, { roster: rows });
    if (live.legal) return weapon;
    if (live.cause === 'jammed') return { ...weapon, jammed: true };
    return { ...weapon, destroyed: true };
  });
}

/**
 * Heat-sink count the heat phase uses: the unit's own count, or the
 * `BASE_HEAT_SINKS` default when the session carries none
 * (`gameSessionHeat.sources.ts` `heatSinks ?? 10`).
 */
export function recordSheetHeatSinkCount(
  heatSinkCount: number | undefined,
): number {
  return heatSinkCount ?? BASE_HEAT_SINKS;
}

/**
 * Base dissipation per turn, as the heat phase computes it. The record
 * sheet and the attack composer's ledger both read this value.
 */
export function recordSheetHeatDissipation(
  heatSinkCount: number | undefined,
  unit: Pick<IGameUnit, 'heatSinkType'>,
  unitState: Pick<IUnitGameState, 'componentDamage'>,
): number {
  return workingHeatSinkCapacity(
    recordSheetHeatSinkCount(heatSinkCount),
    unit.heatSinkType,
    unitState.componentDamage?.heatSinksDestroyed,
  );
}

export interface IRecordSheetLocationRow {
  readonly location: string;
  readonly label: string;
  readonly armor: number;
  readonly maxArmor: number;
  readonly structure: number;
  readonly maxStructure: number;
  readonly destroyed: boolean;
  readonly rearArmor?: number;
  readonly maxRearArmor?: number;
}

export type RecordSheetLocationProjection =
  | {
      readonly status: 'available';
      readonly rows: readonly IRecordSheetLocationRow[];
    }
  | {
      /** Armor for this family lives in `combatState`, not mech locations. */
      readonly status: 'unavailable';
      readonly reason: 'family';
      readonly family: string;
    }
  | {
      /** No construction maxima reached the sheet for this unit. */
      readonly status: 'unavailable';
      readonly reason: 'missing-facts';
    };

function chassisLocations(
  state: Pick<IUnitGameState, 'isTripod'>,
): readonly CombatLocation[] {
  const standard = getStandardLocations();
  return state.isTripod ? [...standard, 'center_leg'] : standard;
}

function locationLabel(
  location: CombatLocation,
  state: Pick<IUnitGameState, 'isQuad'>,
): string {
  // A quad's legs sit in its arm and leg slots (`quadLegAtLocation`).
  const quadLeg = state.isQuad ? quadLegAtLocation(location) : undefined;
  return quadLeg
    ? effectLocationLabel(quadLeg)
    : getLocationDisplayName(location);
}

function hasEntries(
  values: Record<string, number> | undefined,
): values is Record<string, number> {
  return values !== undefined && Object.keys(values).length > 0;
}

/**
 * The sheet's armor and structure rows for this unit's real locations, or
 * an explicit unavailable state instead of invented 0/0 rows.
 */
export function projectRecordSheetLocations(
  state: IUnitGameState,
  maxArmor: Record<string, number> | undefined,
  maxStructure: Record<string, number> | undefined,
): RecordSheetLocationProjection {
  if (state.combatState) {
    return {
      status: 'unavailable',
      reason: 'family',
      family: state.combatState.kind,
    };
  }
  if (!hasEntries(maxArmor) || !hasEntries(maxStructure)) {
    return { status: 'unavailable', reason: 'missing-facts' };
  }
  const allLocations: readonly string[] = getAllLocations();
  const rows = chassisLocations(state).map((location) => {
    const rearKey = `${location}_rear`;
    const hasRear = allLocations.includes(rearKey);
    return {
      location,
      label: locationLabel(location, state),
      armor: state.armor[location] ?? 0,
      maxArmor: maxArmor[location] ?? 0,
      structure: state.structure[location] ?? 0,
      maxStructure: maxStructure[location] ?? 0,
      destroyed: state.destroyedLocations.includes(location),
      ...(hasRear
        ? {
            rearArmor: state.armor[rearKey] ?? 0,
            maxRearArmor: maxArmor[rearKey] ?? 0,
          }
        : {}),
    };
  });
  return { status: 'available', rows };
}
