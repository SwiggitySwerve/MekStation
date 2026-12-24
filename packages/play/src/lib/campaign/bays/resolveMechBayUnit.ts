import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';

export interface MechBaySavedDesign {
  readonly id: string;
  readonly tonnage: number;
  readonly battleValue?: number;
}

export interface MechBayLoadoutMaps {
  readonly unitTonnageById: ReadonlyMap<string, number>;
  readonly unitBattleValueById: ReadonlyMap<string, number>;
  readonly unresolvedUnitIds: ReadonlySet<string>;
  readonly customBvAvailableIds: ReadonlySet<string>;
}

type MechBayRosterUnit = {
  readonly unitId: string;
  readonly unitRef?: string;
  readonly unitSource?: unknown;
  readonly tonnage?: number;
};

export function resolveMechBayLoadout({
  units,
  unitConfigurations,
  unitMaxStates,
  canonicalIndex,
  savedDesigns = [],
  customBattleValues,
}: {
  readonly units: readonly MechBayRosterUnit[];
  readonly unitConfigurations?: Readonly<
    Record<string, { readonly tonnage: number }>
  >;
  /** Holds what a platoon weighs, which its design does not say. */
  readonly unitMaxStates?: Readonly<Record<string, IUnitMaxState>>;
  readonly canonicalIndex: readonly {
    readonly id: string;
    readonly tonnage?: number;
    readonly bv?: number;
  }[];
  readonly savedDesigns?: readonly MechBaySavedDesign[];
  /** By roster unit id; wins over the library row's value. */
  readonly customBattleValues?: ReadonlyMap<string, number>;
}): MechBayLoadoutMaps {
  // prettier-ignore
  const canonicalById = new Map(canonicalIndex.map((entry) => [entry.id, entry]));
  const savedById = new Map(savedDesigns.map((entry) => [entry.id, entry]));
  const unitTonnageById = new Map<string, number>();
  const unitBattleValueById = new Map<string, number>();
  const unresolvedUnitIds = new Set<string>();
  const customBvAvailableIds = new Set<string>();
  for (const unit of units) {
    const parsed = parseRosterUnitSource(unit.unitSource);
    const cachedTonnage =
      unitConfigurations?.[unit.unitId]?.tonnage ||
      unit.tonnage ||
      unitMaxStates?.[unit.unitId]?.newPrice?.upkeep?.tons;
    if (parsed.kind !== 'invalid' && parsed.source === 'custom') {
      // Library rows are keyed by bare id; a vehicle ref names its family.
      const saved = unit.unitRef
        ? savedById.get(unit.unitRef.replace(/^[a-z-]+:/, ''))
        : undefined;
      // A pinned copy gives a value even when the library row is gone.
      const battleValue =
        customBattleValues?.get(unit.unitId) ?? saved?.battleValue;
      if (typeof battleValue === 'number' && battleValue > 0) {
        unitBattleValueById.set(unit.unitId, battleValue);
        customBvAvailableIds.add(unit.unitId);
      }
      if (!saved) {
        unresolvedUnitIds.add(unit.unitId);
        if (cachedTonnage) unitTonnageById.set(unit.unitId, cachedTonnage);
        continue;
      }
      unitTonnageById.set(unit.unitId, cachedTonnage ?? saved.tonnage);
      continue;
    }
    // prettier-ignore
    const canonical = unit.unitRef ? canonicalById.get(unit.unitRef) : undefined;
    const tonnage = cachedTonnage ?? canonical?.tonnage;
    if (tonnage) unitTonnageById.set(unit.unitId, tonnage);
    if (canonical?.bv) unitBattleValueById.set(unit.unitId, canonical.bv);
  }
  // prettier-ignore
  return { unitTonnageById, unitBattleValueById, unresolvedUnitIds, customBvAvailableIds };
}
