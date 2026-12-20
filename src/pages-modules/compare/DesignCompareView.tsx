/**
 * `/compare?design=...`: saved library design against its recorded original,
 * a stock unit or another saved design. A notice explaining a missing or
 * failed side comes first, then the unit pickers, then the result.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import { useCallback, useEffect, useState } from 'react';

import type { IUnitEntry } from '@/types/pages';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import {
  LoadErrorNotice,
  NeedsBaseNotice,
  StockBaseNotice,
} from '@/components/compare/DesignCompareNotice';
import {
  DesignComparePickers,
  type ISavedDesignOption,
  type Listing,
  type PickerState,
} from '@/components/compare/DesignComparePickers';
import { DesignDiffView } from '@/components/compare/DesignDiffView';
import { logger } from '@/utils/logger';

import type { DesignCompareBase, ISavedDesignRef } from './designCompareRoute';

import {
  loadDesignComparison,
  loadStockBasePreview,
  type CompareFetch,
  type DesignComparisonResult,
  type StockBasePreview,
  type StockBaseRef,
} from './designCompareLoader';

export interface DesignCompareViewProps {
  readonly design: ISavedDesignRef | null;
  readonly base: DesignCompareBase;
  readonly onNavigate: (href: string) => void;
  readonly fetchImpl?: CompareFetch;
}

type Dict = Readonly<Record<string, unknown>>;

function asDict(value: unknown): Dict | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Dict)
    : undefined;
}

const defaultFetch: CompareFetch = (url) => fetch(url);

function toOption(value: unknown): ISavedDesignOption | null {
  const entry = asDict(value);
  if (!entry || typeof entry.id !== 'string') return null;
  const name = [entry.chassis, entry.variant]
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .join(' ');
  return {
    id: entry.id,
    label: name || entry.id,
    currentVersion:
      typeof entry.currentVersion === 'number' ? entry.currentVersion : 1,
  };
}

function useSavedDesigns(fetchImpl: CompareFetch): Listing<ISavedDesignOption> {
  const [state, setState] = useState<Listing<ISavedDesignOption>>({
    status: 'loading',
  });
  useEffect(() => {
    let live = true;
    fetchImpl('/api/units/custom')
      .then(async (reply) => {
        const body = asDict(await reply.json());
        if (!reply.ok || !Array.isArray(body?.units)) {
          throw new Error(`status ${reply.status}`);
        }
        const items = body.units
          .map(toOption)
          .filter((item): item is ISavedDesignOption => item !== null)
          .sort((a, b) => a.label.localeCompare(b.label));
        if (live) setState({ status: 'ready', items });
      })
      .catch((error: unknown) => {
        logger.error('Failed to list saved designs:', error);
        if (live) {
          setState({
            status: 'error',
            message: 'Could not load your saved designs.',
          });
        }
      });
    return () => {
      live = false;
    };
  }, [fetchImpl]);
  return state;
}

function useVersions(
  designId: string | undefined,
  fetchImpl: CompareFetch,
): Listing<number> | null {
  const [state, setState] = useState<Listing<number> | null>(null);
  useEffect(() => {
    if (!designId) {
      setState(null);
      return;
    }
    let live = true;
    setState({ status: 'loading' });
    fetchImpl(`/api/units/custom/${encodeURIComponent(designId)}/versions`)
      .then(async (reply) => {
        const body = asDict(await reply.json());
        if (!reply.ok || !Array.isArray(body?.versions)) {
          throw new Error(`status ${reply.status}`);
        }
        const items = body.versions
          .map((entry) => asDict(entry)?.version)
          .filter((version): version is number => typeof version === 'number')
          .sort((a, b) => b - a);
        if (live) setState({ status: 'ready', items });
      })
      .catch(() => {
        // The version picker is optional; the latest version still compares.
        if (live)
          setState({ status: 'error', message: 'Versions unavailable.' });
      });
    return () => {
      live = false;
    };
  }, [designId, fetchImpl]);
  return state;
}

/**
 * Loads whatever `key` (a JSON value) names. A result shows only while its
 * key is current, so a slow earlier load never replaces a newer selection.
 */
function useKeyedLoad<T>(
  key: string | null,
  fetchImpl: CompareFetch,
  load: (key: string, fetchImpl: CompareFetch) => Promise<T>,
): T | 'loading' | null {
  const [state, setState] = useState<{ key: string; value: T } | null>(null);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    void load(key, fetchImpl).then((value) => {
      if (live) setState({ key, value });
    });
    return () => {
      live = false;
    };
  }, [key, fetchImpl, load]);
  if (key === null) return null;
  return state?.key === key ? state.value : 'loading';
}

interface IComparisonKey {
  readonly design: ISavedDesignRef;
  readonly base: DesignCompareBase;
}

function loadComparisonByKey(
  key: string,
  fetchImpl: CompareFetch,
): Promise<DesignComparisonResult> {
  const { design, base } = JSON.parse(key) as IComparisonKey;
  return loadDesignComparison(design, base, fetchImpl);
}

function loadStockBaseByKey(
  key: string,
  fetchImpl: CompareFetch,
): Promise<StockBasePreview> {
  return loadStockBasePreview(JSON.parse(key) as StockBaseRef, fetchImpl);
}

/** The stock base a link chose before any saved design was picked. */
function pendingStockBase(
  design: ISavedDesignRef | null,
  base: DesignCompareBase,
): StockBaseRef | null {
  if (design || base.kind !== 'stock') return null;
  const family: UnitFamily | undefined = base.family;
  return family === undefined
    ? { kind: 'stock', id: base.id }
    : { kind: 'stock', id: base.id, family };
}

/** Whether the pickers need the player, can fold away, or wait on a load. */
function pickerState(
  comparison: DesignComparisonResult | 'loading' | null,
  savedDesigns: Listing<ISavedDesignOption>,
): PickerState {
  if (comparison === null || savedDesigns.status === 'error') {
    return 'attention';
  }
  if (comparison === 'loading') return 'pending';
  return comparison.status === 'ready' ? 'ready' : 'attention';
}

export function DesignCompareView({
  design,
  base,
  onNavigate,
  fetchImpl = defaultFetch,
}: DesignCompareViewProps): React.ReactElement {
  const savedDesigns = useSavedDesigns(fetchImpl);
  const versions = useVersions(design?.id, fetchImpl);
  const comparison = useKeyedLoad(
    design ? JSON.stringify({ design, base } satisfies IComparisonKey) : null,
    fetchImpl,
    loadComparisonByKey,
  );
  const stockBase = pendingStockBase(design, base);
  const stockPreview = useKeyedLoad(
    stockBase ? JSON.stringify(stockBase) : null,
    fetchImpl,
    loadStockBaseByKey,
  );

  const searchStock = useCallback(
    async (
      term: string,
      family: UnitFamily,
    ): Promise<readonly IUnitEntry[]> => {
      const reply = await fetchImpl(
        `/api/catalog?search=${encodeURIComponent(term)}&family=${encodeURIComponent(family)}`,
      );
      const body = asDict(await reply.json());
      if (!reply.ok || body?.success !== true || !Array.isArray(body.data)) {
        throw new Error(`Stock search failed: ${reply.status}`);
      }
      return body.data as IUnitEntry[];
    },
    [fetchImpl],
  );

  return (
    <div className="min-w-0 space-y-3">
      {stockBase && stockPreview !== null && (
        <StockBaseNotice base={stockBase} preview={stockPreview} />
      )}
      {comparison !== null && comparison !== 'loading' && (
        <>
          {comparison.status === 'needs-base' && (
            <NeedsBaseNotice result={comparison} />
          )}
          {comparison.status === 'error' && (
            <LoadErrorNotice result={comparison} />
          )}
        </>
      )}
      <DesignComparePickers
        state={pickerState(comparison, savedDesigns)}
        savedDesigns={savedDesigns}
        versions={versions}
        design={design}
        base={base}
        searchStock={searchStock}
        onNavigate={onNavigate}
      />
      {comparison === 'loading' && (
        <p role="status" className="text-text-theme-secondary text-sm">
          Loading comparison...
        </p>
      )}
      {comparison !== null &&
        comparison !== 'loading' &&
        comparison.status === 'ready' && <DesignDiffView result={comparison} />}
    </div>
  );
}
