/** What a unit's design says about field kitchens. */
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

/** The trades whose designs mount field kitchens: vehicles and conventional aircraft. */
export const KITCHEN_TRADES: ReadonlySet<unknown> = new Set([
  CampaignPersonnelRole.VEHICLE_DRIVER,
  CampaignPersonnelRole.VEHICLE_CREW_NAVAL,
  CampaignPersonnelRole.VEHICLE_CREW_VTOL,
  CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT,
]);

/**
 * The field kitchens on a design's equipment list, one an entry; unit files
 * write `fieldkitchen`, an OmniVehicle's `fieldkitchen:omni`.
 */
export function fieldKitchensOf(design: unknown): number {
  const { equipment } = (design ?? {}) as { equipment?: unknown };
  if (!Array.isArray(equipment)) return 0;
  return equipment.filter((item: { id?: unknown }) =>
    /field-?kitchen(:omni)?$/i.test(String(item?.id)),
  ).length;
}
