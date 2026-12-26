/**
 * Whom a design seats. Apart from `vehicleCrew.ts`, which every campaign page
 * reads: counting a vehicle's crew needs the equipment catalog.
 */
import type {
  IUnitMaxState,
  IVesselCrew,
} from '@/types/campaign/UnitCombatState';
import type { MechCrewType } from '@/types/pilot/MechCrewType';

import { mekChassisIdentityFromUnitData } from '@/engine/adapters/CompendiumAdapter.unitIdentity';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  SMALL_CRAFT_PILOTS,
  smallCraftMountCrew,
} from '@/utils/construction/aerospace/sourceCrew';
import { mekCrewType } from '@/utils/gameplay/crewFatigue';
import { logger } from '@/utils/logger';

import { crewTradeOf } from './crewTrade';
import { isVehicleTrade } from './vehicleCrew';

/** Loads the equipment catalog that a vehicle design's crew is counted from. */
export async function loadCrewCatalog(design: unknown): Promise<void> {
  if (isVehicleTrade(crewTradeOf(design))) await loadCrewEquipment();
}

/** The same for the designs of a whole campaign. */
export async function loadCrewEquipment(): Promise<void> {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
}

/**
 * The full crew of a vehicle design (MegaMek `Compute.getFullCrewSize`);
 * undefined for other units, and while the catalog cannot say.
 */
export function designCrewSize(design: unknown): number | undefined {
  if (!isVehicleTrade(crewTradeOf(design))) return undefined;
  try {
    return mapToVehicleState(design).crewSize ?? undefined;
  } catch (error) {
    logger.warn('Could not count the crew of a vehicle design', { error });
    return undefined;
  }
}

/**
 * Whom a 'Mech design's cockpit seats, as a battle reads it; null for one
 * pilot, undefined for a design that is no 'Mech.
 */
export function designMechCrew(
  design: unknown,
): MechCrewType | null | undefined {
  if (crewTradeOf(design) !== CampaignPersonnelRole.PILOT) return undefined;
  const data = design as Record<string, unknown>;
  const chassis = mekChassisIdentityFromUnitData(data);
  const tonnage = (data.tonnage as number) ?? 50;
  return mekCrewType(chassis, tonnage, data.cockpit) ?? null;
}

/**
 * Whom a small craft design seats (MegaMek `Compute.getFullCrewSize`,
 * :7751-7793); null for a drone and for larger vessels, which keep one seat
 * here; undefined for a design that is no vessel.
 */
export function designVesselCrew(
  design: unknown,
): IVesselCrew | null | undefined {
  if (crewTradeOf(design) !== CampaignPersonnelRole.VESSEL_PILOT)
    return undefined;
  const { unitType, equipment } = design as {
    readonly unitType?: unknown;
    readonly equipment?: unknown;
  };
  if (!/^small\s?craft$/i.test(String(unitType))) return null;
  const mounts: readonly { readonly id?: unknown }[] = Array.isArray(equipment)
    ? equipment
    : [];
  const needs = smallCraftMountCrew(mounts.map(({ id }) => String(id)));
  return needs && { pilots: SMALL_CRAFT_PILOTS, ...needs };
}

/** The seats of a design with named seats, for `rememberSeats`. */
export const designSeats = (
  design: unknown,
): Pick<IUnitMaxState, 'mechCrew' | 'vesselCrew'> => ({
  mechCrew: designMechCrew(design),
  vesselCrew: designVesselCrew(design),
});
