/**
 * Loads one stock design's equipment on demand. Only the selected unit file
 * is fetched; the gallery index carries no equipment. Placement comes from the
 * unit loader the editor uses, which is imported only when a design loads.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import { useCallback, useEffect, useState } from 'react';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';

import type { IMiniatureMount } from './loadout/types';

export type StockLoader = (
  unitId: string,
) => Promise<readonly IMiniatureMount[]>;

export const loadStockMounts: StockLoader = async (unitId) => {
  const unit = await getCanonicalUnitService().getById(unitId, {
    family: 'battlemechs',
    strict: true,
  });
  if (!unit || unit.id !== unitId)
    throw new Error('No stock record for ' + unitId);
  // The loader reads the record cached above and recovers facing that a
  // record keeps only in its critical cells. Jets and weapon add-ons it keeps
  // only as source cells are drawn from those cells.
  const [{ unitLoaderService }, { stockStateMounts }] = await Promise.all([
    import('@/services/units/unitLoaderService/unitLoader'),
    import('./loadout/stock/sourceCellMounts'),
  ]);
  const loaded = await unitLoaderService.loadCanonicalUnit(
    unitId,
    'battlemechs',
  );
  if (!loaded.success || !loaded.state)
    throw new Error(loaded.error ?? 'Could not load ' + unitId);
  return stockStateMounts(loaded.state);
};

export type StockLoadState =
  | { readonly status: 'loading'; readonly unitId: string }
  | {
      readonly status: 'ready';
      readonly unitId: string;
      readonly mounts: readonly IMiniatureMount[];
    }
  | {
      readonly status: 'error';
      readonly unitId: string;
      readonly message: string;
    };

/** The selected design's mounts. A result for any other id is never returned. */
export function useStockMounts(
  unitId: string,
  load: StockLoader = loadStockMounts,
): { readonly state: StockLoadState; readonly retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<StockLoadState>({
    status: 'loading',
    unitId,
  });
  useEffect(() => {
    let live = true;
    setState({ status: 'loading', unitId });
    load(unitId).then(
      (mounts) => {
        if (live) setState({ status: 'ready', unitId, mounts });
      },
      (error: unknown) => {
        if (live)
          setState({
            status: 'error',
            unitId,
            message: error instanceof Error ? error.message : String(error),
          });
      },
    );
    return () => {
      live = false;
    };
  }, [unitId, attempt, load]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return {
    state: state.unitId === unitId ? state : { status: 'loading', unitId },
    retry,
  };
}
