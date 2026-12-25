import { useCallback, useEffect, useMemo, useState } from 'react';

import type { IForce } from '@/types/force';
import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import {
  type UnitLabel,
  unitSearchService,
} from '@/services/units/UnitSearchService';

import {
  buildUnitMap,
  fetchBattleValues,
  fetchBattleValuesOf,
  getAssignedUnitIds,
  type UnitMapEntry,
  withBattleValues,
} from './ForceDetailPage.helpers';

interface IForceUnits {
  /** What the slots show, by reference. */
  readonly units: Map<string, UnitMapEntry>;
  /** Every assigned unit has been looked up, whether it was found or not. */
  readonly ready: boolean;
  /** The picker's choice, empty until the whole list is there. */
  readonly allUnits: readonly IUnitIndexEntry[];
  readonly listState: 'loading' | 'ready' | 'failed';
  readonly loadList: () => void;
}

/**
 * The units of one force: the assigned ones alone, and every unit there is
 * once the picker opens.
 */
export function useForceUnits(
  force: IForce | null,
  pickerOpen: boolean,
): IForceUnits {
  const [labels, setLabels] = useState<ReadonlyMap<string, UnitLabel | null>>(
    new Map(),
  );
  const [values, setValues] = useState<Readonly<Record<string, number>>>({});
  const [allUnits, setAllUnits] = useState<readonly IUnitIndexEntry[]>([]);
  const [complete, setComplete] = useState(false);
  const [listState, setListState] =
    useState<IForceUnits['listState']>('loading');

  const listed = useMemo(() => buildUnitMap(allUnits), [allUnits]);
  const missingKey = JSON.stringify(
    Array.from(new Set(getAssignedUnitIds(force))).filter(
      (ref) => !labels.has(ref) && !listed.has(ref),
    ),
  );

  // Answers are kept by reference, so one that comes late is still right.
  useEffect(() => {
    const missing = JSON.parse(missingKey) as string[];
    if (missing.length === 0) return;
    void (async () => {
      const found = await unitSearchService.getLabels(missing);
      setLabels(
        (known) =>
          new Map([
            ...known,
            ...missing.map((ref) => [ref, found.get(ref) ?? null] as const),
          ]),
      );
      // The server can take seconds to work these out after a start, so the
      // names do not wait for them.
      const battleValues = await fetchBattleValuesOf(found);
      setValues((known) => ({ ...known, ...battleValues }));
    })();
  }, [missingKey]);

  const loadList = useCallback(() => {
    void (async () => {
      setListState('loading');
      const [list, battleValues] = await Promise.all([
        unitSearchService.listUnits(),
        // Without them the rows say that the Battle Value is unavailable.
        fetchBattleValues().catch(() => ({})),
      ]);
      // Shown only now: the list is sorted by Battle Value, and a row must not
      // move away under the pointer.
      setAllUnits(withBattleValues(list.units, battleValues));
      setComplete(list.complete);
      setListState(list.units.length > 0 ? 'ready' : 'failed');
    })();
  }, []);

  useEffect(() => {
    if (pickerOpen && !complete) loadList();
  }, [pickerOpen, complete, loadList]);

  const units = useMemo(() => {
    const map = new Map<string, UnitMapEntry>();
    for (const [ref, label] of labels) {
      if (!label) continue;
      const bv = label.bv ?? values[ref];
      map.set(ref, {
        name: label.name,
        tonnage: label.tonnage,
        ...(bv !== undefined ? { bv } : {}),
      });
    }
    for (const [ref, unit] of listed) map.set(ref, unit);
    return map;
  }, [labels, values, listed]);

  return { units, ready: missingKey === '[]', allUnits, listState, loadList };
}
