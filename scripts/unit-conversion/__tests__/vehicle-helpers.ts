import type { JsonValue } from '../json';

import { vehicle } from '../families/vehicle';
import { writeJson } from '../json';
import { blkFile, setBlock } from './helpers';

/** A vehicle BLK text with the given blocks; `null` leaves a block out. */
export function vehicleText(
  blocks: Readonly<Record<string, string | number | null>>,
): string {
  const all = {
    UnitType: 'Tank',
    Name: 'Fixture',
    year: 3060,
    tonnage: 20,
    motion_type: 'Tracked',
    cruiseMP: 4,
    armor: '10\n10\n10\n10',
    ...blocks,
  };
  return Object.entries(all).reduce(
    (text, [name, value]) =>
      setBlock(text, name, value === null ? null : String(value)),
    '',
  );
}

/** The fields that the tests read, as plain JSON. */
interface WrittenVehicle {
  [field: string]: unknown;
  unitType: string;
  motionType: string;
  weightClass: string;
  techBase: string;
  rulesLevel: string;
  engine: { type: string; rating: number };
  armor: {
    type: string;
    barRating?: number;
    barMaterialRating?: number;
    byLocation: Record<string, number>;
    typeByLocation?: Record<string, number>;
    barRatingByLocation?: Record<string, number>;
  };
  equipment: { location: string; name: string }[];
  componentTechBases?: { chassis?: string; armor?: string };
}

/** The converted unit as the catalog file holds it, read back as plain JSON. */
export function convertVehicle(text: string): WrittenVehicle {
  const unit = vehicle.convert(blkFile(text), () => {});
  if (!unit) throw new Error('The converter gave no unit');
  return JSON.parse(writeJson(unit as JsonValue)) as WrittenVehicle;
}

/** The armor array of a layout: the values 1 to `count`. */
export function armorValues(count: number): string {
  return Array.from({ length: count }, (_, index) => index + 1).join('\n');
}
