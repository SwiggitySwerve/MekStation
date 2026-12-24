/**
 * ProtoMech Record Sheet Data Extractor
 *
 * Produces `IProtoMechRecordSheetData` from a ProtoMech point unit configuration.
 */

import type {
  IProtoMechRecordSheetData,
  IProtoMechUnit,
  IRecordSheetPilot,
  IRecordSheetSPAEntry,
} from '@/types/printing';

import { readBlkProtoEquipmentEntry } from '@/services/conversion/BlkProtoEquipmentEntry';
import { computeRunMP } from '@/utils/construction/protomech';
import { getNativeProtoLocation } from '@/utils/construction/protomech/nativeLocation';
import { getProtoAmmo } from '@/utils/construction/protomech/protoMechAmmo';

import type { IBaseRecordSheetUnitConfig } from './types';

import { extractHeader } from './dataExtractors';
import {
  type ISimpleEquipmentInput,
  mapSimpleRecordSheetEquipment,
} from './simpleEquipmentMapper';

/** ProtoMech location keys. */
type ProtoLoc =
  | 'Head'
  | 'Torso'
  | 'Left Arm'
  | 'Right Arm'
  | 'Legs'
  | 'Main Gun';

/** ProtoMech-specific unit config fields. */
export interface IProtoMechUnitConfig extends IBaseRecordSheetUnitConfig {
  /** Number of ProtoMechs in this point (1–5). */
  pointSize?: number;
  /** Per-proto armor data. Missing entries get synthetic defaults. */
  protos?: Array<{
    index: number;
    armorByLocation: Partial<
      Record<ProtoLoc, { current: number; maximum: number }>
    >;
  }>;
  /** Main gun designation (weapon name). */
  mainGun?: string;
  /** Explicit topology; an empty mount still has internal structure. */
  hasMainGun?: boolean;
  isQuad?: boolean;
  /** Remaining main gun ammo shots. */
  mainGunAmmo?: number;
  hasUMU?: boolean;
  umuMP?: number;
  hasMyomerBooster?: boolean;
  isGlider?: boolean;
  walkMP?: number;
  jumpMP?: number;
  pilot?: IRecordSheetPilot;
  equipment?: ISimpleEquipmentInput[];
}

/** Default armor values per location when absent from config. */
const DEFAULT_ARMOR: Record<ProtoLoc, { current: number; maximum: number }> = {
  Head: { current: 0, maximum: 0 },
  Torso: { current: 0, maximum: 0 },
  'Left Arm': { current: 0, maximum: 0 },
  'Right Arm': { current: 0, maximum: 0 },
  Legs: { current: 0, maximum: 0 },
  'Main Gun': { current: 0, maximum: 0 },
};

/**
 * Build a fully-specified armor map for one proto, filling missing locations
 * with zero values so the renderer always has all 6 keys available.
 */
function buildArmorMap(
  raw?: Partial<Record<ProtoLoc, { current: number; maximum: number }>>,
): Record<ProtoLoc, { current: number; maximum: number }> {
  const locs: ProtoLoc[] = [
    'Head',
    'Torso',
    'Left Arm',
    'Right Arm',
    'Legs',
    'Main Gun',
  ];
  const result = {} as Record<ProtoLoc, { current: number; maximum: number }>;
  for (const loc of locs) {
    result[loc] = raw?.[loc] ?? DEFAULT_ARMOR[loc];
  }
  return result;
}

/**
 * MegaMek 48fcb2f64, BLKProtoMekFile.java:198-231. Use the current mount,
 * since blkSource describes the import and whole-ton bins do not apply.
 */
function protoInventory(mounts: readonly ISimpleEquipmentInput[] = []) {
  return mapSimpleRecordSheetEquipment(
    mounts.map((mount) => {
      const { lookupName, shots } = readBlkProtoEquipmentEntry(
        mount.equipmentId ?? mount.name,
      );
      const ammo = lookupName && getProtoAmmo(lookupName);
      return {
        ...mount,
        locationAbbr:
          mount.locationAbbr ??
          getNativeProtoLocation(mount.location)?.abbreviation,
        ...(ammo
          ? {
              equipmentId: lookupName,
              name: mount.name === mount.equipmentId ? lookupName : mount.name,
              isAmmo: true,
              isWeapon: false,
              ammoCount: mount.ammoCount ?? shots,
            }
          : {}),
      };
    }),
    'small-unit',
  );
}

/** Extract ProtoMech record sheet data from a point configuration. */
export function extractProtoMechData(
  unit: IProtoMechUnitConfig,
  specialAbilities?: readonly IRecordSheetSPAEntry[],
): IProtoMechRecordSheetData {
  const pointSize = Math.min(Math.max(unit.pointSize ?? 1, 1), 5);

  // Build proto entries — synthesise missing ones
  const rawProtos = unit.protos ?? [];
  const protos: IProtoMechUnit[] = Array.from({ length: pointSize }, (_, i) => {
    const raw = rawProtos[i];
    return {
      index: i + 1,
      armorByLocation: buildArmorMap(raw?.armorByLocation),
    };
  });

  return {
    unitType: 'protomech',
    header: extractHeader(unit),
    pointSize,
    protos,
    mainGun: unit.mainGun,
    hasMainGun: unit.hasMainGun,
    isQuad: unit.isQuad ?? false,
    mainGunAmmo: unit.mainGunAmmo,
    hasUMU: unit.umuMP !== undefined ? unit.umuMP > 0 : (unit.hasUMU ?? false),
    isGlider: unit.isGlider ?? false,
    walkMP: unit.walkMP ?? 0,
    runMP: unit.walkMP === undefined ? undefined : computeRunMP(unit.walkMP),
    boostedRunMP:
      unit.walkMP !== undefined && unit.hasMyomerBooster
        ? computeRunMP(unit.walkMP, true)
        : undefined,
    umuMP: unit.umuMP,
    jumpMP: unit.jumpMP ?? 0,
    equipment: protoInventory(unit.equipment),
    pilot: unit.pilot,
    specialAbilities,
  };
}
