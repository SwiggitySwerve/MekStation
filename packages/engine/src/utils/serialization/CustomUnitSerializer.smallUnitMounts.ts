import { itemAt } from '@/utils/indexed';

type Row = Record<string, unknown>;
type Mount = { readonly sourceRow?: number | null };

export class SourceEquipmentRowConflict extends Error {}

/**
 * Contract rows for battle armor and ProtoMech mounts. A mount loaded from
 * source row k writes that row unchanged, except for the facts whose
 * projection differs from the freshly loaded mount's. A mount without a
 * source row, or whose equipment changed, writes its projection.
 */
export function smallUnitEquipmentRows(
  current: { mounts: readonly Mount[]; rows: readonly Row[] },
  loaded: { mounts: readonly Mount[]; rows: readonly Row[] },
  sourceRows: readonly Row[],
  purpose: 'document' | 'fingerprint',
): Row[] {
  const claimed = new Set<number>();
  return current.mounts.map((mount, i) => {
    const projected = itemAt(current.rows, i);
    const k = mount.sourceRow;
    // Null means added in the editor. Absence in an older sourced draft
    // cannot distinguish a new mount from an untouched source installation.
    if (k === undefined && sourceRows.length && purpose === 'document')
      throw new SourceEquipmentRowConflict(
        'This older draft cannot identify the source equipment row for each installation. Reopen the original design and repeat the equipment edit. Your draft remains open.',
      );
    if (k == null) return projected;
    // The source mapper creates one mount for each row, in source order.
    if (loaded.mounts[k]?.sourceRow !== k || !sourceRows[k])
      throw new TypeError(`Missing source equipment row ${k}`);
    if (claimed.has(k))
      throw new TypeError(`Two mounts claim source equipment row ${k}`);
    claimed.add(k);
    const original = itemAt(loaded.rows, k);
    if (projected.id !== original.id) return projected;
    const edited = Object.entries(projected).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(original[key]),
    );
    const dropped = Object.keys(original).filter((key) => !(key in projected));
    const row: Row = { ...sourceRows[k], ...Object.fromEntries(edited) };
    for (const key of dropped) delete row[key];
    return row;
  });
}
