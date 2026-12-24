import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';

export interface SavedDesignOption {
  readonly id: string;
  readonly name: string;
  readonly tonnage: number;
  /** Absent when the row cannot prove which saved revision it lists. */
  readonly currentVersion?: number;
}
export type SavedDesignRejection = {
  readonly reason:
    | 'empty-id'
    | 'non-battlemech'
    | 'empty-name'
    | 'invalid-tonnage';
};
function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
function mapRow(
  row: Record<string, unknown>,
  battleMechsOnly: boolean,
): SavedDesignOption | SavedDesignRejection {
  if (!nonEmpty(row.id)) return { reason: 'empty-id' };
  if (
    battleMechsOnly &&
    (row.unitType ?? row.entityType) !== UnitType.BATTLEMECH
  ) {
    return { reason: 'non-battlemech' };
  }
  if (!nonEmpty(row.name)) return { reason: 'empty-name' };
  const tonnage = row.tonnage;
  if (
    typeof tonnage !== 'number' ||
    !Number.isFinite(tonnage) ||
    tonnage <= 0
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
  };
}
/**
 * Rows a player may pick from. `battleMechsOnly` is for a caller that can use
 * no other family; without it the caller has already chosen the families.
 */
export function validateSavedDesignIndex(
  rows: unknown,
  battleMechsOnly: boolean,
): {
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
    const mapped = mapRow(entry as Record<string, unknown>, battleMechsOnly);
    if ('reason' in mapped) rejected.push(mapped);
    else options.push(mapped);
  }
  return { options, rejected };
}
