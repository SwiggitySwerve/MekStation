import type { IUnitContract } from '@/types/contracts';
import type { IRecordSheetHeader } from '@/types/printing/RecordSheetTypes';

import { mapHeatSinkType } from '@/services/conversion/ValueMappings';
import {
  capitalArcLabel,
  mapCapitalDefinitionToView,
} from '@/services/units/unitLoaderService/capitalShipView';
import { UnsupportedUnitTypeError } from '@/types/printing';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { parseLargeAerospaceMount } from '@/utils/construction/aerospace/aerospaceMountFlags';
import { capitalStructure } from '@/utils/construction/aerospace/capitalStructure';
import {
  groupLargeAerospaceMounts,
  largeAerospaceHeatByArc,
  resolveLargeAerospaceMountBV,
} from '@/utils/construction/aerospace/dropShipMountBV';
import { largeAerospaceArcName } from '@/utils/construction/aerospace/largeBVTrace';
import {
  getEquipmentEntry,
  getLargeAerospaceAmmoEntry,
} from '@/utils/construction/equipmentBVResolver';
import { calculateHeatDissipation } from '@/utils/construction/heatSinkCalculations';
import { itemAt } from '@/utils/indexed';

import { capitalSheetWeapons } from './capitalSheetInventory';
import { capitalCargoLines } from './capitalSheetTransport';

const ARMOR_CODES: Readonly<Record<string, string>> = {
  NOSE: 'NOS',
  LEFT_SIDE: 'LS',
  RIGHT_SIDE: 'RS',
  AFT: 'AFT',
  FRONT_LEFT_SIDE: 'FLS',
  FRONT_RIGHT_SIDE: 'FRS',
  AFT_LEFT_SIDE: 'ALS',
  AFT_RIGHT_SIDE: 'ARS',
};

/** MML 62bf193 PrintDropship/PrintCapitalShip, both paper sizes. */
export function selectCapitalTemplate(data: {
  shipType: string;
  motionType?: string;
}): string {
  if (data.shipType === UnitType.DROPSHIP) {
    if (data.motionType !== 'SPHEROID' && data.motionType !== 'AERODYNE')
      throw new UnsupportedUnitTypeError('capital DropShip hull');
    return `dropship_${data.motionType.toLowerCase()}_default`;
  }
  const key: Readonly<Record<string, string>> = {
    [UnitType.JUMPSHIP]: 'jumpship_default',
    [UnitType.WARSHIP]: 'warship_default',
    [UnitType.SPACE_STATION]: 'spacestation_default',
  };
  const template = key[data.shipType];
  if (!template)
    throw new UnsupportedUnitTypeError(`capital hull ${data.shipType}`);
  return template;
}

/** Keep the source arc and bay number intact. Rear DropShip arcs are distinct. */
export function capitalBayLabel(
  shipType: string,
  bay: { arc: string; number: number },
): string {
  const label =
    largeAerospaceArcName(bay.arc, shipType === UnitType.DROPSHIP) ??
    capitalArcLabel(bay.arc);
  return label + ' · ' + (bay.number ? 'Bay ' + bay.number : 'Equipment');
}

/** Keep the paper name intact. BLKFile.java:274-278,361-381 (48fcb2f64)
 * distinguishes ammunition shots from variable equipment size. */
function capitalItem(sourceIndex: number, id: string, name: string) {
  const parsed = parseLargeAerospaceMount(id);
  const item: {
    sourceIndex: number;
    name: string;
    displayName?: string;
    ammoCount?: number;
  } = { sourceIndex, name };
  if (!parsed || parsed.size !== undefined) return item;
  if (parsed.quantity === undefined) {
    const entry = getEquipmentEntry(parsed.id);
    if (entry?.name) item.displayName = entry.name;
  } else {
    const ammo = getLargeAerospaceAmmoEntry(parsed.id);
    const shots = Number(parsed.quantity);
    if (ammo?.name && Number.isSafeInteger(shots)) {
      item.displayName = ammo.name;
      item.ammoCount = shots;
    }
  }
  return item;
}

/** Project validated source facts and existing domain owners; no saved BV estimate. */
export function extractCapitalData(
  source: IUnitContract,
): ICapitalRecordSheetData {
  return projectCapitalData(source);
}

function projectCapitalData(source: IUnitContract) {
  const shipType = String(source.unitType);
  const motionType =
    typeof source.motionType === 'string' ? source.motionType : undefined;
  selectCapitalTemplate({ shipType, motionType });
  const view = mapCapitalDefinitionToView(source, source.id);
  const capitalType =
    view.unitType === UnitType.DROPSHIP ? undefined : view.unitType;
  const mounts = (source.equipment ?? []).map((m) => ({
    equipmentId: m.id,
    location: m.location,
  }));
  const resolution = resolveLargeAerospaceMountBV(mounts, capitalType);
  const weaponBays = groupLargeAerospaceMounts(mounts, capitalType).map(
    (b) => ({
      arc: b.arc,
      number: b.number,
      items: b.indices.map((i) => {
        const { equipmentId } = itemAt(mounts, i);
        return capitalItem(
          i,
          equipmentId,
          itemAt(source.equipment!, i).name ?? equipmentId,
        );
      }),
    }),
  );
  const heatByArc = largeAerospaceHeatByArc(resolution, mounts, capitalType);
  const heatSinkCount = source.heatSinks?.count;
  const header: IRecordSheetHeader = {
    unitName: view.name,
    chassis: source.chassis ?? view.name,
    model: source.model ?? '',
    tonnage: view.tonnage,
    techBase: String(source.techBase) === 'MIXED' ? 'Mixed' : view.techBase,
    rulesLevel: String(source.rulesLevel),
    era: String(source.era),
    ...(typeof source.role === 'string' ? { role: source.role } : {}),
    ...(view.bv.scope === 'complete' ? { battleValue: view.bv.total } : {}),
  };
  return {
    unitType: 'capital' as const,
    header,
    shipType,
    motionType,
    bv: view.bv,
    armorType: view.armorType,
    armor: Object.entries(source.armor?.byArc ?? {}).map(([arc, points]) => ({
      arc,
      code: ARMOR_CODES[arc],
      points,
    })),
    structuralIntegrity: view.structuralIntegrity,
    safeThrust: view.safeThrust,
    maxThrust: view.maxThrust,
    fuel: view.fuel,
    heatSinkCount,
    heatCapacity: source.heatSinks
      ? calculateHeatDissipation(
          mapHeatSinkType(source.heatSinks.type),
          source.heatSinks.count,
        )
      : undefined,
    heatByArc,
    crew: view.crew,
    transport: view.transport,
    kf: view.kf,
    integrity: capitalStructure(
      shipType,
      view.tonnage,
      typeof source.driveCoreType === 'number' ? source.driveCoreType : 3,
      typeof source.jumpRange === 'number' ? source.jumpRange : 30,
      source.hasSail === true,
    ),
    weaponBays,
    unresolved: resolution.unresolved,
    sheet: {
      ...capitalSheetWeapons(
        shipType,
        motionType,
        mounts.map((mount, i) => ({
          ...mount,
          name: itemAt(source.equipment!, i).name ?? mount.equipmentId,
        })),
        resolution,
        capitalType,
      ),
      // Aero.initializeThresh: a tenth of the arc's armor, rounded up
      // (Aero.java:1728-1731).
      thresholds: Object.fromEntries(
        Object.entries(source.armor?.byArc ?? {}).map(([arc, points]) => [
          arc,
          Math.ceil(points / 10),
        ]),
      ),
      cargo: capitalCargoLines(source.transporters),
      gravDecks: (source.gravDecks ?? []) as readonly number[],
      lithiumFusion: source.hasLFBattery === true,
      // Entity.isClan() follows the chassis of a mixed design.
      clan:
        String(source.techBase) === 'CLAN' ||
        (String(source.techBase) === 'MIXED' &&
          source.componentTechBases?.chassis === 'CLAN'),
    },
  };
}

export type ICapitalRecordSheetData = ReturnType<typeof projectCapitalData>;
