/**
 * Stock catalog comparison: up to four catalog units side by side.
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 *
 * @spec openspec/specs/unit-comparison/spec.md
 */
import { useEffect, useState, useCallback } from 'react';

import type { IUnitDetails } from '@/types/pages';

import {
  ComparisonGrid,
  CompareSearchResults,
  CompareSlotsHint,
} from '@/components/pages/compare/ComparePage.components';
import { Input } from '@/components/ui';
import { logger } from '@/utils/logger';

import { loadComparisonCatalog, type ComparisonUnit } from './compareFetch';

const MAX_COMPARE = 4;

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

export const MAX_STOCK_COMPARE = MAX_COMPARE;

export function StockCompareView(): React.ReactElement {
  const [catalog, setCatalog] = useState<
    readonly ComparisonUnit[] | 'loading' | 'error'
  >('loading');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUnits, setSelectedUnits] = useState<IUnitDetails[]>([]);
  const [loadingUnits, setLoadingUnits] = useState<Set<string>>(new Set());

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;

    const abortCatalogFetch = () => {
      disposed = true;
      controller.abort();
    };

    window.addEventListener('beforeunload', abortCatalogFetch);
    window.addEventListener('pagehide', abortCatalogFetch);

    async function fetchCatalog() {
      try {
        const entries = await loadComparisonCatalog((url) =>
          fetch(url, { signal: controller.signal }),
        );
        if (!disposed) setCatalog(entries);
      } catch (err) {
        if (disposed || controller.signal.aborted || isAbortError(err)) return;
        logger.error('Failed to fetch catalog:', err);
        setCatalog('error');
      }
    }
    fetchCatalog();

    return () => {
      window.removeEventListener('beforeunload', abortCatalogFetch);
      window.removeEventListener('pagehide', abortCatalogFetch);
      abortCatalogFetch();
    };
  }, []);

  const search = searchTerm.toLowerCase();
  const filteredCatalog =
    typeof catalog === 'string' || !search
      ? []
      : catalog
          .filter(
            (unit) =>
              unit.name.toLowerCase().includes(search) ||
              unit.chassis.toLowerCase().includes(search),
          )
          .slice(0, 10);

  const addUnit = useCallback(
    async (entry: ComparisonUnit) => {
      if (selectedUnits.length >= MAX_COMPARE) return;
      if (selectedUnits.some((u) => u.id === entry.id)) return;

      setLoadingUnits((prev) => new Set(prev).add(entry.id));

      try {
        const response = await fetch(
          `/api/units?id=${encodeURIComponent(entry.id)}`,
        );
        const data = (await response.json()) as {
          success: boolean;
          data?: IUnitDetails;
        };

        if (data.success && data.data) {
          setSelectedUnits((prev) => [...prev, data.data as IUnitDetails]);
        }
      } catch (err) {
        logger.error('Failed to load unit:', err);
      } finally {
        setLoadingUnits((prev) => {
          const next = new Set(prev);
          next.delete(entry.id);
          return next;
        });
      }

      setSearchTerm('');
    },
    [selectedUnits],
  );

  const removeUnit = (id: string) => {
    setSelectedUnits((prev) => prev.filter((u) => u.id !== id));
  };

  return (
    <>
      <div>
        <Input
          type="text"
          placeholder="Search units"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          disabled={selectedUnits.length >= MAX_COMPARE}
          variant="large"
          aria-label="Search units to compare"
        />

        <CompareSearchResults
          catalogStatus={typeof catalog === 'string' ? catalog : 'ready'}
          filteredCatalog={filteredCatalog}
          loadingUnits={loadingUnits}
          onAddUnit={addUnit}
          searchTerm={searchTerm}
          selectedUnits={selectedUnits}
        />
      </div>

      {(selectedUnits.length > 0 ||
        (!search && typeof catalog !== 'string')) && (
        <ComparisonGrid
          maxCompare={MAX_COMPARE}
          selectedUnits={selectedUnits}
          onRemoveUnit={removeUnit}
        />
      )}
      <CompareSlotsHint
        maxCompare={MAX_COMPARE}
        selectedCount={selectedUnits.length}
      />
    </>
  );
}
