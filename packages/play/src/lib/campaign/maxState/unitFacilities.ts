/** What a unit's design says about field kitchens and MASH theatres. */
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

type Facilities = Pick<IUnitMaxState, 'fieldKitchens' | 'mashTheatres'>;

/** The trades whose designs mount field kitchens: vehicles and conventional aircraft. */
const KITCHEN_TRADES: ReadonlySet<unknown> = new Set([
  CampaignPersonnelRole.VEHICLE_DRIVER,
  CampaignPersonnelRole.VEHICLE_CREW_NAVAL,
  CampaignPersonnelRole.VEHICLE_CREW_VTOL,
  CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT,
]);

/** Theatres a vessel has without mounting one (`MASHCapacity.java:70-81`). */
const VESSEL_THEATRES: Readonly<Record<string, number>> = {
  DropShip: 1,
  JumpShip: 1,
  WarShip: 2,
  'Space Station': 3,
};

/** One entry of `fieldkitchen` or `fieldkitchen:omni` is one kitchen. */
const kitchens = (id: string): number =>
  /field-?kitchen(:omni)?$/i.test(id) ? 1 : 0;

/** An entry such as `mash-equipment:omni:size:5.0` holds five theatres. */
function theatres(id: string): number {
  const mash = /mash-equipment(?::omni)?(?::size:([\d.]+))?$/i.exec(id);
  return mash ? Math.floor(Number(mash[1] ?? 1)) : 0;
}

/**
 * The kitchens and theatres of a design, for the trades that can have them. 0
 * is kept, so a unit without one is not read again on every load.
 */
export function facilitiesOf(design: unknown, crewRole: unknown): Facilities {
  const { equipment, unitType } = (design ?? {}) as {
    equipment?: unknown;
    unitType?: unknown;
  };
  const items: readonly { id?: unknown }[] = Array.isArray(equipment)
    ? equipment
    : [];
  const sum = (count: (id: string) => number): number =>
    items.reduce((total, item) => total + count(String(item?.id)), 0);
  const cooks = KITCHEN_TRADES.has(crewRole);
  return {
    ...(cooks && { fieldKitchens: sum(kitchens) }),
    ...((cooks || crewRole === CampaignPersonnelRole.VESSEL_PILOT) && {
      mashTheatres: sum(theatres) + (VESSEL_THEATRES[String(unitType)] ?? 0),
    }),
  };
}

/** Whether limits saved earlier lack a count their trade should have. */
export const lacksFacilities = (limits: IUnitMaxState): boolean =>
  Object.keys(facilitiesOf(undefined, limits.crewRole)).some(
    (key) => limits[key as keyof Facilities] === undefined,
  );
