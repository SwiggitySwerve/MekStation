import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';

export interface SavedDesignOption {
  readonly id: string;
  readonly name: string;
  /** 0 for infantry, which has none. */
  readonly tonnage: number;
  /** Absent when the row cannot prove which saved revision it lists. */
  readonly currentVersion?: number;
  /** The year the design is first built; absent when it names none. */
  readonly year?: number;
}
export type SavedDesignRejection = {
  readonly reason: 'empty-id' | 'empty-name' | 'invalid-tonnage';
};
function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
function mapRow(
  row: Record<string, unknown>,
): SavedDesignOption | SavedDesignRejection {
  if (!nonEmpty(row.id)) return { reason: 'empty-id' };
  if (!nonEmpty(row.name)) return { reason: 'empty-name' };
  const { tonnage } = row;
  const weightless = (row.unitType ?? row.entityType) === UnitType.INFANTRY;
  if (
    typeof tonnage !== 'number' ||
    !Number.isFinite(tonnage) ||
    (weightless ? tonnage < 0 : tonnage <= 0)
  ) {
    return { reason: 'invalid-tonnage' };
  }
  return {
    id: row.id,
    name: row.name,
    tonnage,
    ...(isSavedDesignVersion(row.currentVersion)
      ? { currentVersion: row.currentVersion }
      : {}),
    ...(typeof row.year === 'number' ? { year: row.year } : {}),
  };
}
/** Rows a player may pick from. The caller has already chosen the families. */
export function validateSavedDesignIndex(rows: unknown): {
  readonly options: readonly SavedDesignOption[];
  readonly rejected: readonly SavedDesignRejection[];
} {
  const options: SavedDesignOption[] = [];
  const rejected: SavedDesignRejection[] = [];
  if (!Array.isArray(rows))
    return { options, rejected: [{ reason: 'empty-id' }] };
  for (const entry of rows) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      rejected.push({ reason: 'empty-id' });
      continue;
    }
    const mapped = mapRow(entry as Record<string, unknown>);
    if ('reason' in mapped) rejected.push(mapped);
    else options.push(mapped);
  }
  return { options, rejected };
}
