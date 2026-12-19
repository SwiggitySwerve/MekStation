/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { parseUnitReference } from '@/types/unit/UnitIndex';

/** Returns the bare Mech id, or undefined for anything that cannot match. */
export function mechId(reference: string): string | undefined {
  if (!reference || /\s/.test(reference)) return undefined;
  let parsed: ReturnType<typeof parseUnitReference>;
  try {
    parsed = parseUnitReference(reference);
  } catch {
    return undefined;
  }
  if ((parsed.family ?? 'battlemechs') !== 'battlemechs') return undefined;
  // An unrecognised prefix is not a canonical id.
  if (parsed.id.includes(':')) return undefined;
  return parsed.id;
}
