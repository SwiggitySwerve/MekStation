/**
 * Stock catalog comparison: up to four catalog units side by side.
 */
import { useEffect, useState, useCallback, useId } from 'react';

import type { IUnitDetails } from '@/types/pages';

import { Input, Notice } from '@/components/ui';
import {
  ComparisonGrid,
  CompareSearchResults,
  CompareSlotsHint,
} from '@/pages-modules/compare/ComparePage.components';
import { logger } from '@/utils/logger';
import { unitNameIncludes } from '@/utils/unit/composeUnitName';

import { loadComparisonCatalog, type ComparisonUnit } from './compareFetch';

const MAX_COMPARE = 4;

export function StockCompareView(): React.ReactElement {
  const [catalog, setCatalog] = useState<
    readonly ComparisonUnit[] | 'loading' | 'error'
  >('loading');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUnits, setSelectedUnits] = useState<IUnitDetails[]>([]);
  const [loadingUnits, setLoadingUnits] = useState<Set<string>>(new Set());
  /** Name of the last picked unit when it could not be loaded. */
  const [failedUnit, setFailedUnit] = useState<string | null>(null);
  const hintId = useId();
  const full = selectedUnits.length >= MAX_COMPARE;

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
        if (disposed) return;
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
      : catalog.filter((unit) => unitNameIncludes(unit, search)).slice(0, 10);

  const addUnit = useCallback(
    async (entry: ComparisonUnit) => {
      if (selectedUnits.length >= MAX_COMPARE) return;
      if (selectedUnits.some((u) => u.id === entry.id)) return;

      setLoadingUnits((prev) => new Set(prev).add(entry.id));
      setFailedUnit(null);

      try {
        const response = await fetch(
          `/api/units?id=${encodeURIComponent(entry.id)}`,
        );
        const data = (await response.json()) as {
          success: boolean;
          data?: IUnitDetails;
        };

        const unit = data.success ? data.data : undefined;
        if (!unit) throw new Error(`No unit data for ${entry.id}`);
        // Other picks may have landed while this one loaded.
        setSelectedUnits((prev) =>
          prev.length >= MAX_COMPARE ? prev : [...prev, unit],
        );
        setSearchTerm('');
      } catch (err) {
        logger.error('Failed to load unit:', err);
        setFailedUnit(entry.name);
      } finally {
        setLoadingUnits((prev) => {
          const next = new Set(prev);
          next.delete(entry.id);
          return next;
        });
      }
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
          disabled={full}
          aria-describedby={full ? hintId : undefined}
          variant="large"
          aria-label="Search units to compare"
        />

        <Notice className="mt-2">
          {failedUnit &&
            `Could not load ${failedUnit}. Pick it again to retry.`}
        </Notice>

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
        id={hintId}
        maxCompare={MAX_COMPARE}
        selectedCount={selectedUnits.length}
      />
    </>
  );
}
