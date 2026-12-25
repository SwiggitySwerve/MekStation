/**
 * The file of a saved design, made on the server by the exporter the design
 * page downloads with (unitDesignExport.ts).
 *
 * The exporter's loader reads a saved design through the page's API client,
 * whose relative address reaches nothing from inside the server. So the
 * server answers that one read from the library itself.
 */

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { exportSavedUnitDesign } from '@/services/units/unitDesignExport';
import { getUnitRepository } from '@/services/units/UnitRepository';

export type DesignFile =
  | {
      /** The saved version the file was made from. */
      readonly version: number;
      readonly name: string;
      readonly filename: string;
      readonly text: string;
      /** What the file does not carry, as the design page lists it. */
      readonly caveats: readonly string[];
    }
  | { readonly error: string };

const NOT_SAVED = 'That design is not saved in the library.';
const UNREADABLE = 'That design could not be read, so no file was written.';

/** The saved data as GET /api/units/custom/:id gives it, or null. */
function savedDesign(id: string) {
  const record = getUnitRepository().getById(id);
  if (!record) return null;
  const parsedData = JSON.parse(record.data) as Record<string, unknown>;
  return { ...record, parsedData };
}

/** The same answer the page's `customUnitApiService.getById` gives. */
async function readFromLibrary(id: string): Promise<IFullUnit | null> {
  const saved = savedDesign(id);
  if (!saved) return null;
  const { chassis, variant, currentVersion, createdAt, updatedAt } = saved;
  return {
    ...saved.parsedData,
    id,
    chassis,
    variant,
    currentVersion,
    createdAt,
    updatedAt,
  } as unknown as IFullUnit;
}

export async function designFileOf(unitId: string): Promise<DesignFile> {
  customUnitApiService.getById = readFromLibrary;
  try {
    const saved = savedDesign(unitId);
    if (!saved) return { error: NOT_SAVED };
    const result = await exportSavedUnitDesign(saved);
    if (result.status !== 'ready') return { error: result.message };
    return {
      version: saved.currentVersion,
      name: `${saved.chassis} ${saved.variant}`.trim(),
      filename: result.file.filename,
      text: result.file.content,
      caveats: result.caveats,
    };
  } catch {
    return { error: UNREADABLE };
  }
}
