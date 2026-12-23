import { IAmmunition } from '@/types/equipment/AmmunitionTypes';
import { IElectronics } from '@/types/equipment/ElectronicsTypes';
import { IMiscEquipment } from '@/types/equipment/MiscEquipmentTypes';
import { IWeapon } from '@/types/equipment/weapons/interfaces';
import { logger } from '@/utils/logger';

import type {
  IEquipmentIndexData,
  IEquipmentLoadResult,
} from './EquipmentLoaderTypes';

import {
  convertAmmunition,
  convertElectronics,
  convertMiscEquipment,
  convertPhysicalWeapon,
  convertWeapon,
  type IEquipmentFile,
  type IRawAmmunitionData,
  type IRawElectronicsData,
  type IRawMiscEquipmentData,
  type IRawPhysicalWeaponData,
  type IRawWeaponData,
} from './EquipmentConverters';
import { readJsonFile } from './EquipmentFileReader';
import {
  isEquipmentReadAborted,
  type EquipmentReadOutcome,
} from './equipmentLoadAbort';
import {
  AMMUNITION_SHAPE,
  ELECTRONICS_SHAPE,
  MISC_EQUIPMENT_SHAPE,
  validateShapeFromFile,
  WEAPON_SHAPE,
} from './EquipmentShapeValidation';

export interface IEquipmentOfficialLoadTargets {
  readonly weapons: Map<string, IWeapon>;
  readonly ammunition: Map<string, IAmmunition>;
  readonly electronics: Map<string, IElectronics>;
  readonly miscEquipment: Map<string, IMiscEquipment>;
}

function recordFileLoadFailure(
  errors: string[],
  category: string,
  filePath: string,
): void {
  const message = `Failed to load ${category} from ${filePath} (missing, unreadable, or malformed)`;
  errors.push(message);
  logger.error(`[EquipmentOfficialLoader] ${message}`);
}

type IndexCategory = 'weapons' | 'ammunition' | 'electronics' | 'miscellaneous';

const INDEX_CATEGORIES: readonly IndexCategory[] = [
  'weapons',
  'ammunition',
  'electronics',
  'miscellaneous',
];

/**
 * index.json is the only record of which files make up the catalog, so every
 * category must be listed as an object of file paths. Anything else means the
 * catalog cannot be proven complete; null tells the caller to fail the load.
 */
function readIndexFileLists(
  indexData: IEquipmentIndexData | null | undefined,
): Record<IndexCategory, string[]> | null {
  const files = indexData?.files;
  if (!files || typeof files !== 'object') return null;
  const lists = {} as Record<IndexCategory, string[]>;
  for (const category of INDEX_CATEGORIES) {
    const entry: unknown = files[category];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return null;
    }
    const paths = Object.values(entry);
    if (!paths.every((path) => typeof path === 'string')) return null;
    lists[category] = paths;
  }
  return lists;
}

/**
 * The document is unloading, so the remaining files would only be cancelled
 * too. Report what was loaded and flag the load as incomplete without
 * recording a single failure - nothing actually failed.
 */
function interruptedLoadResult(
  itemsLoaded: number,
  errors: string[],
  warnings: string[],
): IEquipmentLoadResult {
  return { success: false, itemsLoaded, errors, warnings, interrupted: true };
}

export async function loadOfficialEquipmentSource(
  basePath: string,
  targets: IEquipmentOfficialLoadTargets,
  signal?: AbortSignal,
): Promise<IEquipmentLoadResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  let itemsLoaded = 0;

  try {
    // Load index.json for data-driven file discovery
    const indexData = await readJsonFile<IEquipmentIndexData>(
      'index.json',
      basePath,
      signal,
    );
    if (isEquipmentReadAborted(indexData)) {
      return interruptedLoadResult(itemsLoaded, errors, warnings);
    }
    const fileLists = readIndexFileLists(indexData);
    if (!fileLists) {
      recordFileLoadFailure(errors, 'index', 'index.json');
      warnings.push('Failed to load index from index.json');
      return {
        success: false,
        itemsLoaded,
        errors,
        warnings,
      };
    }

    // Request every listed file at once, then read the answers in index order
    // below, so later files still overwrite earlier ones and failures are
    // reported in the same order. A reader never rejects.
    const reads = new Map(
      INDEX_CATEGORIES.flatMap((category) => fileLists[category]).map(
        (file) => [file, readJsonFile<unknown>(file, basePath, signal)],
      ),
    );

    // Load weapon files (data-driven from index.json)
    for (const weaponFile of fileLists.weapons) {
      const weaponData = (await reads.get(weaponFile)) as EquipmentReadOutcome<
        IEquipmentFile<IRawWeaponData>
      >;
      if (isEquipmentReadAborted(weaponData)) {
        return interruptedLoadResult(itemsLoaded, errors, warnings);
      }
      if (weaponData && Array.isArray(weaponData.items)) {
        // Cross-language schema-bridge gate.
        //
        // In dev/test we round-trip every item through the canonical
        // contract before handing it to the per-shape converter. This
        // is the TypeScript-side mirror of `schema_gate.validate_*` in
        // Python; together they catch silent shape drift between the
        // writer and reader sides at first contact.
        //
        // Production builds skip this cost. The CI `schema-bridge`
        // job already gates merges on corpus conformance via the
        // `--shape all --strict` Python harness, so re-parsing at
        // runtime in production buys nothing but allocations.
        //
        // The weapons/ directory holds two shapes: WeaponContract for
        // ranged weapons (energy-laser.json etc.) and
        // PhysicalWeaponContract for physical.json. The default-
        // validator argument matches the directory's "primary" shape;
        // file-level `$schema` headers re-route per-file when present.
        validateShapeFromFile(
          weaponFile,
          weaponData.$schema,
          weaponData.items,
          WEAPON_SHAPE,
        );
        // physical.json shares the weapons/ directory but is sized by
        // tonnage, so it has its own converter.
        const isPhysical = weaponData.$schema?.endsWith(
          'physical-weapon-schema.json',
        );
        weaponData.items.forEach((item) => {
          const weapon = isPhysical
            ? convertPhysicalWeapon(item as unknown as IRawPhysicalWeaponData)
            : convertWeapon(item);
          targets.weapons.set(weapon.id, weapon);
          itemsLoaded++;
        });
      } else {
        recordFileLoadFailure(errors, 'weapons', weaponFile);
        warnings.push(`Failed to load weapons from ${weaponFile}`);
      }
    }

    // Load ammunition files (data-driven from index.json)
    for (const ammoFile of fileLists.ammunition) {
      const ammoData = (await reads.get(ammoFile)) as EquipmentReadOutcome<
        IEquipmentFile<IRawAmmunitionData>
      >;
      if (isEquipmentReadAborted(ammoData)) {
        return interruptedLoadResult(itemsLoaded, errors, warnings);
      }
      if (ammoData && Array.isArray(ammoData.items)) {
        // Schema-bridge gate. Ammunition files in the corpus today don't
        // carry `$schema` headers, so the default validator
        // (`AmmunitionContract`) handles the entire directory.
        validateShapeFromFile(
          ammoFile,
          ammoData.$schema,
          ammoData.items,
          AMMUNITION_SHAPE,
        );
        ammoData.items.forEach((item) => {
          const ammo = convertAmmunition(item);
          targets.ammunition.set(ammo.id, ammo);
          itemsLoaded++;
        });
      } else {
        recordFileLoadFailure(errors, 'ammunition', ammoFile);
        warnings.push(`Failed to load ammunition from ${ammoFile}`);
      }
    }

    // Load electronics files (data-driven from index.json)
    for (const elecFile of fileLists.electronics) {
      const electronicsData = (await reads.get(
        elecFile,
      )) as EquipmentReadOutcome<IEquipmentFile<IRawElectronicsData>>;
      if (isEquipmentReadAborted(electronicsData)) {
        return interruptedLoadResult(itemsLoaded, errors, warnings);
      }
      if (electronicsData && Array.isArray(electronicsData.items)) {
        // Schema-bridge gate. Electronics files all carry
        // `$schema: ../../_schema/electronics-schema.json` so the
        // default-validator argument is more of a safety net than a
        // primary code path.
        validateShapeFromFile(
          elecFile,
          electronicsData.$schema,
          electronicsData.items,
          ELECTRONICS_SHAPE,
        );
        electronicsData.items.forEach((item) => {
          const electronics = convertElectronics(item);
          targets.electronics.set(electronics.id, electronics);
          itemsLoaded++;
        });
      } else {
        recordFileLoadFailure(errors, 'electronics', elecFile);
        warnings.push(`Failed to load electronics from ${elecFile}`);
      }
    }

    // Load misc equipment files (data-driven from index.json)
    for (const miscFile of fileLists.miscellaneous) {
      const miscData = (await reads.get(miscFile)) as EquipmentReadOutcome<
        IEquipmentFile<IRawMiscEquipmentData>
      >;
      if (isEquipmentReadAborted(miscData)) {
        return interruptedLoadResult(itemsLoaded, errors, warnings);
      }
      if (miscData && Array.isArray(miscData.items)) {
        // Schema-bridge gate. Misc files all carry
        // `$schema: ../../_schema/misc-equipment-schema.json`.
        validateShapeFromFile(
          miscFile,
          miscData.$schema,
          miscData.items,
          MISC_EQUIPMENT_SHAPE,
        );
        miscData.items.forEach((item) => {
          const equipment = convertMiscEquipment(item);
          targets.miscEquipment.set(equipment.id, equipment);
          itemsLoaded++;
        });
      } else {
        recordFileLoadFailure(errors, 'miscellaneous equipment', miscFile);
        warnings.push(
          `Failed to load miscellaneous equipment from ${miscFile}`,
        );
      }
    }

    // An index that lists no files, or files that hold no items, is an empty catalog, not a ready one.
    if (errors.length === 0 && itemsLoaded === 0) {
      errors.push('equipment catalog files list no items (0 loaded)');
    }

    return {
      success: errors.length === 0,
      itemsLoaded,
      errors,
      warnings,
    };
  } catch (e) {
    errors.push(`Failed to load equipment: ${e}`);
    return {
      success: false,
      itemsLoaded,
      errors,
      warnings,
    };
  }
}
