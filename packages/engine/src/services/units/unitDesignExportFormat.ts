/**
 * The library page selects a file format here. unitDesignExport.ts writes it.
 */

import { isUnitFamily, type UnitFamily } from '@/types/unit/UnitIndex';

import {
  getFamilyForUnitType,
  isReadOnlyUnitDefinition,
} from './unitLoaderService/definitionTypes';

export enum UnitDesignExportFormat {
  MTF = 'mtf',
  BLK = 'blk',
}

/** The library record fields a download needs; the detail page's UnitData fits. */
export interface IUnitDesignExportSource {
  readonly id: string;
  readonly chassis: string;
  readonly variant: string;
  readonly unitType: string;
  /** The saved revision on screen; the file is written only from this one. */
  readonly currentVersion: number;
  readonly parsedData?: Readonly<Record<string, unknown>>;
}

export const UNIT_DESIGN_EXPORT_READ_ONLY_MESSAGE =
  'Capital ships are view-only in MekStation, so they cannot be downloaded as BLK files yet.';

const GUN_EMPLACEMENT_EXPORT_MESSAGE =
  'Gun emplacements are view-only in MekStation, so they cannot be downloaded as BLK files yet.';

export function getUnitDesignExportFamily(
  source: Pick<IUnitDesignExportSource, 'unitType' | 'parsedData'>,
): UnitFamily | undefined {
  const stored = source.parsedData?.family;
  if (isUnitFamily(stored)) return stored;
  // A family-less saved definition is a BattleMech or a pre-family save.
  return getFamilyForUnitType(source.unitType);
}

/** Why this design has no download, or undefined when it has one. */
export function getUnitDesignExportUnavailableReason(
  source: Pick<IUnitDesignExportSource, 'unitType' | 'parsedData'>,
): string | undefined {
  const family = getUnitDesignExportFamily(source);
  if (!family)
    return `MekStation has no file format for ${source.unitType} designs.`;
  if (isReadOnlyUnitDefinition({ family, unitType: source.unitType }))
    return family === 'gunemplacements'
      ? GUN_EMPLACEMENT_EXPORT_MESSAGE
      : UNIT_DESIGN_EXPORT_READ_ONLY_MESSAGE;
  return undefined;
}

/** The format a design downloads as, or undefined when it cannot download. */
export function getUnitDesignExportFormat(
  source: Pick<IUnitDesignExportSource, 'unitType' | 'parsedData'>,
): UnitDesignExportFormat | undefined {
  if (getUnitDesignExportUnavailableReason(source) !== undefined)
    return undefined;
  return getUnitDesignExportFamily(source) === 'battlemechs'
    ? UnitDesignExportFormat.MTF
    : UnitDesignExportFormat.BLK;
}

/** Library ids never travel in the file; the name is only chassis and model. */
export function getUnitDesignExportFilename(
  chassis: string,
  variant: string,
  format: UnitDesignExportFormat,
): string {
  const base = `${chassis} ${variant}`
    .replace(/['"`]/g, '')
    .replace(/[^A-Za-z0-9\-_.() ]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '');
  return `${base || 'unit'}.${format}`;
}
