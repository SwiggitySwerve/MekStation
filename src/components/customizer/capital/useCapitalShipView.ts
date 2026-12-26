import { useEffect, useReducer, useState } from 'react';

import type { TabInfo } from '@/stores/useTabManagerStore';

import { unitLoaderService } from '@/services/units/unitLoaderService';
import { type ICapitalShipView } from '@/services/units/unitLoaderService/capitalShipView';
import {
  getCapitalShipView,
  registerCapitalShipView,
} from '@/services/units/unitLoaderService/capitalShipViewRegistry';

/**
 * The open view of a tab. A page reload drops it, so it is read from the
 * library again; null when that entry cannot be read, undefined meanwhile.
 */
export function useCapitalShipView(
  tab: TabInfo,
): ICapitalShipView | null | undefined {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const [failedId, setFailedId] = useState<string>();
  const { id, librarySource } = tab;
  const view = getCapitalShipView(id);
  const missing = !view;
  useEffect(() => {
    if (!missing || !librarySource) return;
    let current = true;
    void unitLoaderService
      .loadUnit(librarySource.id, librarySource.source, 'capital')
      .then(({ familyState }) => {
        if (!current) return;
        if (familyState?.store !== 'capital') return setFailedId(id);
        registerCapitalShipView({ ...familyState.state, id });
        refresh();
      })
      .catch(() => current && setFailedId(id));
    return () => {
      current = false;
    };
  }, [id, librarySource, missing]);
  return view ?? (librarySource && failedId !== id ? undefined : null);
}
