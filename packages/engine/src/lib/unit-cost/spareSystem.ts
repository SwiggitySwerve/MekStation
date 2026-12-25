/**
 * The name and price of a gyro, cockpit or frame taken off a 'Mech. As with a
 * rated engine (`ratedEngine.ts`) the name says what the part fits, so stores
 * need no other record of it. MekHQ e7adc2c6f campaign/parts/meks:
 * MekGyro.java:149-152 compares type and tons, MekCockpit.java:129-131 the type,
 * MekLocation.java:273-305 the location, the unit's tons, the structure type
 * (for Endo Steel with its side) and triple-strength myomer. A quad's legs have
 * location names of their own here.
 */
import type { IUnitSpares } from '@/types/campaign/UnitCombatState';

import {
  mapGyroType,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import {
  COCKPIT_DEFINITIONS,
  getNativeCockpitType,
} from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { GYRO_DEFINITIONS, GyroType } from '@/types/construction/GyroType';
import {
  INTERNAL_STRUCTURE_DEFINITIONS,
  InternalStructureType,
  mapSerializedStructureType,
} from '@/types/construction/InternalStructureType';
import { calculateGyroWeight } from '@/utils/construction/gyroCalculations';

import { mechCostSlots, type IMechCostUnit } from './mechCostSlots';
import { COCKPIT_COST, fellBack, frameCost, GYRO_COST } from './mechSystemCost';

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** `Standard Gyro (3 Tons)`; undefined for a unit without a gyro. */
export function spareGyroName(
  type: GyroType,
  engineRating: number,
): string | undefined {
  const tons = calculateGyroWeight(engineRating, type);
  const name = GYRO_DEFINITIONS.find((one) => one.type === type)?.name;
  return name && tons > 0 ? `${name} (${tons} Tons)` : undefined;
}

/** `Small Cockpit`, and `Command Console (Cockpit)` for one not called so. */
const cockpitTitle = (name: string): string =>
  /cockpit/i.test(name) ? name : `${name} (Cockpit)`;

export function spareCockpitName(type: string): string | undefined {
  const name = COCKPIT_DEFINITIONS.find((one) => one.type === type)?.name;
  return name && cockpitTitle(name);
}

export interface ISpareFrame {
  readonly location: MechLocation;
  /** Tons of the unit the frame is for. */
  readonly tonnage: number;
  readonly structure: InternalStructureType;
  readonly tripleStrength: boolean;
}

/** The name of a frame without its location, which goes in front. */
function frameKind(frame: Omit<ISpareFrame, 'location'>): string | undefined {
  const structure = INTERNAL_STRUCTURE_DEFINITIONS.find(
    ({ type }) => type === frame.structure,
  );
  return (
    structure &&
    `Frame (${frame.tonnage} Tons, ${structure.name}${frame.tripleStrength ? ', Triple-Strength' : ''})`
  );
}

/** `Left Arm Frame (50 Tons, Endo Steel (IS), Triple-Strength)`. */
export function spareFrameName(frame: ISpareFrame): string | undefined {
  const kind = frameKind(frame);
  return kind && `${frame.location} ${kind}`;
}

/**
 * What stores call the gyro, cockpit and frames of a 'Mech's unit file or saved
 * design. Left out: a system whose type the file does not name, and the frames
 * of a unit built from several or with a myomer the name does not tell.
 */
export function spareNames(design: Partial<IMechCostUnit>): IUnitSpares {
  const { tonnage = 0, engine, gyro, cockpit, structure } = design;
  const gyroType = mapGyroType(gyro?.type ?? '');
  const gyroName =
    gyro && !fellBack(gyroType === GyroType.STANDARD, gyro.type)
      ? spareGyroName(gyroType, engine?.rating ?? 0)
      : undefined;
  const cockpitType = getNativeCockpitType(cockpit ?? '');
  const cockpitName = cockpitType && spareCockpitName(cockpitType);
  const myomer = mechCostSlots({ techBase: '', ...design, tonnage })
    .map(({ key }) => key)
    .filter((key) => /myomer|tsm$/.test(key));
  const structureType = mapSerializedStructureType(
    structure?.type ?? '',
    mapTechBase(design.techBase ?? ''),
  );
  const frame =
    structure &&
    !structure.typeByLocation &&
    !structure.locationTonnage &&
    !fellBack(
      structureType === InternalStructureType.STANDARD,
      structure.type,
    ) &&
    myomer.every((key) => /^(?:is|cl)?(?:triplestrengthmyomer|tsm)$/.test(key))
      ? frameKind({
          tonnage,
          structure: structureType,
          tripleStrength: myomer.length > 0,
        })
      : undefined;
  return {
    ...(gyroName && { gyro: gyroName }),
    ...(cockpitName && { cockpit: cockpitName }),
    ...(frame && { frame }),
  };
}

const PLACES: ReadonlySet<string> = new Set(
  Object.values(MechLocation).map(slug),
);

/** C-bills for a part one of these names or its part id stands for. */
export function spareSystemPrice(part: string): number | undefined {
  const id = slug(part);
  const [, gyroName, whole, half] =
    /^(.+-gyro)-(\d+)(?:-(5))?-tons$/.exec(id) ?? [];
  const gyro = GYRO_DEFINITIONS.find(({ name }) => slug(name) === gyroName);
  if (gyro && gyro.weightMultiplier > 0) {
    const tons = Number(`${whole}.${half ?? 0}`);
    // MekGyro.java:134-145: by the hundreds of the engine's rating.
    return GYRO_COST[gyro.type] * Math.floor(tons / gyro.weightMultiplier);
  }
  const cockpit = COCKPIT_DEFINITIONS.find(
    ({ name }) => slug(cockpitTitle(name)) === id,
  );
  if (cockpit) return COCKPIT_COST[cockpit.type];
  const [, place = '', tons, built = ''] =
    /^(.+)-frame-(\d+)-tons-(.+)$/.exec(id) ?? [];
  const structure = INTERNAL_STRUCTURE_DEFINITIONS.find(
    ({ name }) => slug(name) === built.replace(/-triple-strength$/, ''),
  );
  return structure && PLACES.has(place)
    ? frameCost(
        structure.type,
        built.endsWith('-triple-strength'),
        Number(tons),
      )
    : undefined;
}
