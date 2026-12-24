/**
 * What the single and the batch import share: reading a chosen file, renaming
 * a payload, suggesting a free name and wording a refusal.
 */

import type { IImportResult } from '@/services/core/types';
import type { ISaveResult } from '@/services/units/CustomUnitApiService';

import { getFileService } from '@/services/persistence/FileService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';

export type ImportPayload = Record<string, unknown>;

export function isRecord(value: unknown): value is ImportPayload {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Read one chosen file. A JSON file holding an array gives one result per
 * entry; every other file gives a single result. Throws on another extension.
 */
export async function readUnitFile(
  file: File,
): Promise<IImportResult | readonly IImportResult[]> {
  if (!/\.(json|mtf|blk)$/i.test(file.name))
    throw new Error('Choose a JSON, MTF or BLK file.');
  if (/\.json$/i.test(file.name)) {
    const list = await getFileService().importUnitList(file);
    if (list) return list;
  }
  return getFileService().importUnit(file);
}

/**
 * The payload under a new variant name. Source payloads carry the name beside
 * the source text; JSON payloads carry it in the unit, bare or enveloped. An
 * infantry, battle armor or ProtoMech design carries it again in the editor
 * state it reopens from.
 */
export function renameImportPayload(
  payload: ImportPayload,
  variant: string,
): ImportPayload {
  const name = variant.trim();
  if ('sourceFormat' in payload) return { ...payload, variant: name };
  const rename = (unit: ImportPayload): ImportPayload => ({
    ...unit,
    variant: name,
    model: name,
    ...(isRecord(unit.smallUnitEditor) && {
      smallUnitEditor: {
        ...unit.smallUnitEditor,
        model: name,
        name: [unit.smallUnitEditor.chassis, name].filter(Boolean).join(' '),
      },
    }),
  });
  return isRecord(payload.unit)
    ? { ...payload, unit: rename(payload.unit) }
    : rename(payload);
}

/**
 * The variant to offer after the server refused `payload`'s name. Returns ''
 * when none can be worked out; a failed lookup never throws.
 */
export async function suggestImportVariant(
  payload: ImportPayload,
  result: ISaveResult,
): Promise<string> {
  const suggestion = result.suggestedName?.suggestedVariant || '';
  if ('sourceFormat' in payload) return suggestion;
  const unit = isRecord(payload.unit) ? payload.unit : payload;
  if (typeof unit.chassis !== 'string') return suggestion;
  try {
    const name = await customUnitApiService.suggestCloneName(
      unit.chassis,
      String(unit.variant || unit.model || ''),
    );
    return name.suggestedVariant;
  } catch {
    // The JSON route names the whole unit; the field takes the variant.
    const prefix = `${unit.chassis} `;
    return suggestion.startsWith(prefix) ? suggestion.slice(prefix.length) : '';
  }
}

/** The server's reason for refusing an import, one issue per line. */
export function importFailureMessage(result: ISaveResult): string {
  return [
    result.error || 'Failed to import unit',
    ...(result.validationErrors ?? []),
  ].join('\n');
}
