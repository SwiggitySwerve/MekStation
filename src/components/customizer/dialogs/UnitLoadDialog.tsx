/**
 * Dialog for loading existing units (canonical or custom) into a new tab.
 * Provides search and filtering capabilities.
 */

import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useId,
  useRef,
} from 'react';

import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { ModalOverlay } from '@/components/ui/ModalOverlay';
import { Notice } from '@/components/ui/Notice';
import { IUnitIndexEntry } from '@/services/core/types';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { WeightClass } from '@/types/enums/WeightClass';
import { ICustomUnitIndexEntry } from '@/types/persistence/UnitPersistence';
import { formatNumberWithSeparators } from '@/utils/formatting';
import { logger } from '@/utils/logger';
import { unitNameIncludes } from '@/utils/unit/composeUnitName';
import { unitTechLabel, type UnitTechLabel } from '@/utils/unit/unitTechLabel';

import { customizerStyles as cs } from '../styles';
import styles from './UnitLoadDialog.module.css';
import {
  isSameLibraryUnit,
  UnitSearchFilters,
  UnitTableState,
  type UnitSource,
  UnitWithSource,
} from './UnitLoadDialog.parts';
import { useWholeRowsHeight } from './wholeRows';

/**
 * Source of the unit being loaded
 */
export type LoadUnitSource = 'canonical' | 'custom';

export interface UnitLoadDialogProps {
  /** Whether dialog is open */
  isOpen: boolean;
  isLoadingUnit?: boolean;
  /** A failure for the selected entry. The library can still be searched. */
  unitLoadError?: string | null;
  onSelectionChange?: () => void;
  onCreateBlankUnit?: () => void;
  onConfigureNewUnit?: () => void;
  /** Called when a unit is selected for loading */
  onLoadUnit: (unit: IUnitIndexEntry, source: LoadUnitSource) => void;
  /** Called when dialog is cancelled */
  onCancel: () => void;
}

/** One collator for the whole sort; it orders exactly as `localeCompare`. */
const NAME_ORDER = new Intl.Collator();

/** Custom designs first, then by name ignoring leading punctuation. */
function sortedLibraryUnits(
  canonicalUnits: readonly IUnitIndexEntry[],
  customUnits: readonly ICustomUnitIndexEntry[],
): UnitWithSource[] {
  const inNameOrder = (units: UnitWithSource[]): UnitWithSource[] =>
    units
      .map((unit) => ({
        unit,
        key: `${unit.chassis} ${unit.variant}`.replace(/^[\p{P}\p{Z}\s]+/u, ''),
      }))
      .sort((a, b) => NAME_ORDER.compare(a.key, b.key))
      .map(({ unit }) => unit);

  return [
    ...inNameOrder(customUnits.map(mapCustomUnitIndexEntry)),
    ...inNameOrder(
      canonicalUnits.map((unit) => ({ ...unit, source: 'canonical' as const })),
    ),
  ];
}

function matchesFilters(
  unit: UnitWithSource,
  filters: {
    searchQuery: string;
    techBaseFilter: UnitTechLabel | 'all';
    weightClassFilter: WeightClass | 'all';
  },
) {
  if (!unitNameIncludes(unit, filters.searchQuery)) return false;
  if (
    filters.techBaseFilter !== 'all' &&
    unitTechLabel(unit) !== filters.techBaseFilter
  ) {
    return false;
  }
  if (
    filters.weightClassFilter !== 'all' &&
    unit.weightClass !== filters.weightClassFilter
  ) {
    return false;
  }

  return true;
}

export function UnitLoadDialog({
  isOpen,
  isLoadingUnit = false,
  unitLoadError,
  onSelectionChange,
  onCreateBlankUnit,
  onConfigureNewUnit,
  onLoadUnit,
  onCancel,
}: UnitLoadDialogProps): React.ReactElement {
  const titleId = useId();

  // Search and filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [techBaseFilter, setTechBaseFilter] = useState<UnitTechLabel | 'all'>(
    'all',
  );
  const [weightClassFilter, setWeightClassFilter] = useState<
    WeightClass | 'all'
  >('all');
  const [sourceFilter, setSourceFilter] = useState<UnitSource>('all');

  // Data state
  const [canonicalUnits, setCanonicalUnits] = useState<IUnitIndexEntry[]>([]);
  const [customUnits, setCustomUnits] = useState<ICustomUnitIndexEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [selectedUnit, setSelectedUnit] = useState<UnitWithSource | null>(null);

  // Load units when dialog opens
  useEffect(() => {
    if (!isOpen) return;

    let active = true;
    setIsLoading(true);
    setLoadError(null);
    setSelectedUnit(null);
    setSearchQuery('');

    Promise.all([
      getCanonicalUnitService().getIndex({ strict: true, family: 'all' }),
      customUnitApiService.list(),
    ])
      .then(([canonical, custom]) => {
        if (!active) return;
        setCanonicalUnits([...canonical]);
        setCustomUnits([...custom]);
        setIsLoading(false);
      })
      .catch((error) => {
        if (!active) return;
        setCanonicalUnits([]);
        setCustomUnits([]);
        setLoadError(
          'Could not load the library. Check your connection and try again.',
        );
        // Handled: the alert above reports it and offers Retry.
        logger.warn('Failed to load units:', error);
        setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, retryCount]);

  const libraryUnits = useMemo(
    () => sortedLibraryUnits(canonicalUnits, customUnits),
    [canonicalUnits, customUnits],
  );

  const filteredUnits = useMemo(
    () =>
      libraryUnits.filter(
        (unit) =>
          (sourceFilter === 'all' || unit.source === sourceFilter) &&
          matchesFilters(unit, {
            searchQuery,
            techBaseFilter,
            weightClassFilter,
          }),
      ),
    [
      libraryUnits,
      searchQuery,
      techBaseFilter,
      weightClassFilter,
      sourceFilter,
    ],
  );

  useEffect(() => {
    if (
      selectedUnit &&
      !filteredUnits.some((unit) => isSameLibraryUnit(unit, selectedUnit))
    ) {
      setSelectedUnit(null);
      onSelectionChange?.();
    }
  }, [filteredUnits, selectedUnit, onSelectionChange]);

  const handleSelection = useCallback(
    (unit: UnitWithSource) => {
      if (!isSameLibraryUnit(unit, selectedUnit)) {
        onSelectionChange?.();
      }
      setSelectedUnit(unit);
    },
    [selectedUnit, onSelectionChange],
  );

  // Handle load
  const handleLoad = useCallback(() => {
    if (selectedUnit && !isLoadingUnit) {
      onLoadUnit(selectedUnit, selectedUnit.source);
    }
  }, [selectedUnit, onLoadUnit, isLoadingUnit]);

  // Handle double-click to load immediately
  const handleDoubleClick = useCallback(
    (unit: UnitWithSource) => {
      onLoadUnit(unit, unit.source);
    },
    [onLoadUnit],
  );

  // Phones: the list ends on a whole row above the sticky footer.
  const listFrameRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listHeight = useWholeRowsHeight(
    listFrameRef,
    listRef,
    `${isOpen}-${isLoading}-${filteredUnits.length}`,
  );

  return (
    <ModalOverlay
      isOpen={isOpen}
      ariaLabelledBy={titleId}
      onClose={onCancel}
      fullScreenOnMobile
      className="sm:short-screen:fixed sm:short-screen:inset-0 sm:short-screen:m-0 sm:short-screen:h-dvh sm:short-screen:max-h-dvh sm:short-screen:max-w-none sm:short-screen:rounded-none sm:short-screen:border-0 sm:short-screen:pl-[env(safe-area-inset-left)] sm:short-screen:pr-[env(safe-area-inset-right)] flex w-full flex-col sm:mx-4 sm:max-h-[80vh] sm:max-w-6xl"
    >
      {/* Header and quick-start actions merge into one top bar on landscape
          phones so the catalog list keeps vertical room. */}
      <div className="sm:short-screen:border-edge-box sm:short-screen:flex sm:short-screen:items-center sm:short-screen:gap-3 sm:short-screen:border-b sm:short-screen:px-4 sm:short-screen:py-1 shrink-0">
        {/* Header */}
        <div
          className={`${cs.dialog.header} sm:short-screen:!contents shrink-0`}
        >
          <h3 id={titleId} className={cs.dialog.headerTitle}>
            {onCreateBlankUnit ? 'Add Unit' : 'Load Unit from Library'}
          </h3>
          <IconButton
            icon="close"
            label="Close dialog"
            onClick={onCancel}
            className="sm:short-screen:order-last sm:short-screen:ml-auto"
          />
        </div>

        {onCreateBlankUnit && (
          <div className="bg-surface-raised border-edge-box sm:short-screen:border-b-0 sm:short-screen:bg-transparent sm:short-screen:p-0 shrink-0 border-b p-4">
            {/* Each action carries its own caption directly under it, aligned to
                the button's left edge. The two actions sit side by side at the
                same height; on phones they share two equal columns so the
                catalog keeps more height. On phones the captions wrap at the
                button's width (w-0 min-w-full) so they never push the second
                action away from the first; both are short enough to stay one
                even 13px line in a 390px phone column. From 640px each caption
                keeps its own single line, which may run past a narrow button. */}
            <div className="sm:short-screen:gap-2 grid grid-cols-2 items-start gap-3 sm:flex sm:flex-row sm:justify-start">
              <div className="flex min-w-0 flex-col gap-2">
                <Button
                  type="button"
                  onClick={onCreateBlankUnit}
                  aria-describedby={`${titleId}-blank-help`}
                  className="max-sm:w-full"
                >
                  New Blank Unit
                </Button>
                <p
                  id={`${titleId}-blank-help`}
                  className="text-text-theme-secondary sm:short-screen:hidden m-0 w-0 min-w-full text-xs leading-snug sm:w-auto sm:whitespace-nowrap"
                >
                  A 50-ton Inner Sphere Mech.
                </p>
              </div>
              {onConfigureNewUnit && (
                <div className="flex min-w-0 flex-col gap-2">
                  <Button
                    type="button"
                    onClick={onConfigureNewUnit}
                    aria-describedby={`${titleId}-configure-help`}
                    className="max-sm:w-full"
                  >
                    Set Up a New Unit…
                  </Button>
                  <p
                    id={`${titleId}-configure-help`}
                    className="text-text-theme-secondary sm:short-screen:hidden m-0 w-0 min-w-full text-xs leading-snug sm:w-auto sm:whitespace-nowrap"
                  >
                    Pick type, tonnage and tech.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      {onCreateBlankUnit && (
        <p className="text-text-theme-secondary sm:short-screen:hidden hidden shrink-0 px-4 pt-3 text-xs leading-[18px] sm:block">
          Or start from a catalog unit. Official units and saved designs open as
          editable copies.
        </p>
      )}

      <UnitSearchFilters
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        setSourceFilter={setSourceFilter}
        setTechBaseFilter={setTechBaseFilter}
        setWeightClassFilter={setWeightClassFilter}
        sourceFilter={sourceFilter}
        techBaseFilter={techBaseFilter}
        weightClassFilter={weightClassFilter}
      />

      {/* Unit table */}
      {/* Phones: the list is cut to whole rows (the frame keeps any spare
          height) and snaps row by row, so no row is ever cut by the footer. */}
      <div ref={listFrameRef} className="flex min-h-0 flex-1 flex-col">
        <div
          ref={listRef}
          className={`${styles.landscapeList} min-h-0 flex-1 scroll-pb-4 overflow-auto overscroll-contain pb-4 max-sm:snap-y max-sm:snap-proximity`}
          style={
            listHeight === undefined
              ? undefined
              : { height: listHeight, flex: 'none' }
          }
        >
          {loadError ? (
            <div className="p-4">
              <Notice
                action={
                  <Button
                    type="button"
                    onClick={() => setRetryCount((count) => count + 1)}
                  >
                    Retry Loading Library
                  </Button>
                }
              >
                {loadError}
              </Notice>
            </div>
          ) : (
            <UnitTableState
              filteredUnits={filteredUnits}
              handleDoubleClick={handleDoubleClick}
              isLoading={isLoading}
              listRef={listRef}
              selectedUnit={selectedUnit}
              setSelectedUnit={handleSelection}
            />
          )}
        </div>
      </div>

      {/* Footer */}
      <div
        className={`${cs.dialog.footerBetween} bg-surface-base sm:short-screen:!pt-1 sm:short-screen:!pb-[max(0.25rem,env(safe-area-inset-bottom))] shrink-0 gap-3 max-sm:flex-col max-sm:items-stretch max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]`}
      >
        {unitLoadError ? (
          <div id={`${titleId}-load-error`} className="min-w-0">
            <Notice>{unitLoadError}</Notice>
          </div>
        ) : (
          <span
            id={`${titleId}-load-hint`}
            className="text-text-theme-secondary text-sm max-sm:w-full"
          >
            {formatNumberWithSeparators(filteredUnits.length)} unit
            {filteredUnits.length !== 1 ? 's' : ''} found.
            {!selectedUnit &&
              filteredUnits.length > 0 &&
              ' Select one to load.'}
          </span>
        )}
        <div className="flex w-full items-center justify-end gap-2 max-sm:flex-col sm:w-auto sm:flex-none">
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            className="max-sm:hidden"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleLoad}
            disabled={!selectedUnit || isLoadingUnit}
            aria-busy={isLoadingUnit}
            aria-describedby={
              unitLoadError
                ? `${titleId}-load-error`
                : !selectedUnit
                  ? `${titleId}-load-hint`
                  : undefined
            }
            className="w-full sm:w-auto"
          >
            {isLoadingUnit ? 'Loading Unit…' : 'Load Unit'}
          </Button>
        </div>
      </div>
    </ModalOverlay>
  );
}
