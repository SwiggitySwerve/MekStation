import React, { useContext, useId, useMemo, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingState } from '@/components/ui/LoadingState';
import { Notice } from '@/components/ui/Notice';
import { useEquipmentBrowser } from '@/hooks/useEquipmentBrowser';
import { SortColumn } from '@/stores/useEquipmentStore';
import { IEquipmentItem } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  equipmentRowName,
  techTwinIds,
  troopTwinLabels,
} from '@/utils/equipment/equipmentTechSide';

import workbenchStyles from '../CustomizerWorkbench.module.css';
import { MoreBelowCue } from '../shared/MoreBelowCue';
import { CompactFilterBar } from './CompactFilterBar';
import {
  getCatalogCapacityNotice,
  getCompactAvailabilitySummary,
} from './EquipmentBrowser.model';
import {
  EquipmentBrowserUnitContext,
  EquipmentBrowserUnitProvider,
} from './EquipmentBrowserUnitContext';
import { EquipmentCatalogCard } from './EquipmentCatalogCard';
import { useCatalogViewport } from './useCatalogViewport';

/**
 * Shown only when a single-page list overflows its viewport. A paged list
 * shows its page line alone, so paging and scrolling cues never mix.
 */
const SCROLL_HINT = 'More below';

export interface EquipmentBrowserProps {
  viewOwner?: object;
  unitType?: UnitType;
  onAddEquipment: (equipment: IEquipmentItem) => void;
  onAddAndPlace?: (equipment: IEquipmentItem) => void;
  className?: string;
  readOnly?: boolean;
  addHint?: string;
}

export function EquipmentBrowser(
  props: EquipmentBrowserProps,
): React.ReactElement {
  return (
    <EquipmentBrowserUnitProvider>
      <EquipmentBrowserContent {...props} />
    </EquipmentBrowserUnitProvider>
  );
}

function EquipmentBrowserContent({
  onAddEquipment,
  onAddAndPlace,
  className = '',
  readOnly = false,
  addHint = 'Added to the unit.',
  unitType,
  viewOwner,
}: EquipmentBrowserProps): React.ReactElement {
  const browser = useEquipmentBrowser({ unitType, viewOwner });
  const unit = useContext(EquipmentBrowserUnitContext);
  const twins = useMemo(
    () => techTwinIds(browser.candidates),
    [browser.candidates],
  );
  const troops = useMemo(
    () => troopTwinLabels(browser.candidates),
    [browser.candidates],
  );
  const rowName = (equipment: IEquipmentItem): string =>
    equipmentRowName(
      equipment.name,
      twins.has(equipment.id) ? equipment : undefined,
      troops.get(equipment.id),
    );
  const capacity = unit ? getCatalogCapacityNotice(unit) : undefined;
  // At the limit every Add names the notice as its description.
  const limitNoteId = useId();
  const atLimitNoteId = capacity?.limitText ? limitNoteId : undefined;
  const { scrollRef, hasMoreBelow, selectedId, inspect } =
    useCatalogViewport(browser);
  const [feedback, setFeedback] = useState({
    message: '',
    count: 0,
    owner: browser.viewOwner,
  });
  const showFeedback =
    Boolean(feedback.message) && feedback.owner === browser.viewOwner;
  const {
    paginatedEquipment,
    isLoading,
    error,
    unitYear,
    unitTechBase,
    currentPage,
    totalPages,
    totalItems,
    sortColumn,
    sortDirection,
  } = browser;
  const lastPage = Math.max(1, totalPages);
  const add = (equipment: IEquipmentItem): void => {
    if (readOnly) return;
    onAddEquipment(equipment);
    setFeedback((previous) => ({
      message: `${rowName(equipment)}. ${addHint}`,
      count: previous.count + 1,
      owner: browser.viewOwner,
    }));
  };

  const sortButton = (
    column: SortColumn,
    label: string,
    catalogColumn?: 'name' | 'weight' | 'criticalSlots',
  ): React.ReactElement => (
    <Button
      key={column}
      variant="ghost"
      aria-pressed={sortColumn === column}
      aria-label={`Sort by ${column === 'weight' ? 'weight' : label.toLowerCase()}${sortColumn === column ? `, ${sortDirection === 'asc' ? 'ascending' : 'descending'}` : ''}`}
      onClick={() => browser.setSort(column)}
      {...(catalogColumn ? { 'data-catalog-column': catalogColumn } : {})}
      className={workbenchStyles.catalogSortButton}
    >
      <span className={workbenchStyles.catalogSortLabel}>{label}</span>
      <span aria-hidden="true" className={workbenchStyles.catalogSortArrow}>
        <AppIcon
          name={
            sortColumn === column && sortDirection === 'desc'
              ? 'chevron-down'
              : 'chevron-up'
          }
          size="inline"
        />
      </span>
    </Button>
  );

  if (error)
    return (
      <div className={`p-4 ${className}`}>
        <Notice
          title="Failed to load equipment"
          action={
            <Button type="button" onClick={browser.refresh}>
              Try Again
            </Button>
          }
        >
          {error}
        </Notice>
      </div>
    );

  return (
    <section
      aria-label="Equipment catalog"
      className={`bg-surface-base flex min-h-0 min-w-0 flex-col ${className}`}
    >
      <CompactFilterBar
        activeCategories={browser.activeCategories}
        showAll={browser.showAllCategories}
        hidePrototype={browser.hidePrototype}
        hideOneShot={browser.hideOneShot}
        hideUnavailable={browser.hideUnavailable}
        hideAmmoWithoutWeapon={browser.hideAmmoWithoutWeapon}
        search={browser.search}
        onSelectCategory={browser.selectCategory}
        onShowAll={browser.showAll}
        onTogglePrototype={browser.toggleHidePrototype}
        onToggleOneShot={browser.toggleHideOneShot}
        onToggleUnavailable={browser.toggleHideUnavailable}
        onToggleAmmoWithoutWeapon={browser.toggleHideAmmoWithoutWeapon}
        onSearchChange={browser.setSearch}
        onClearFilters={browser.clearFilters}
        capacity={capacity}
        limitNoteId={limitNoteId}
        resultSummary={
          isLoading
            ? 'Loading…'
            : `${totalItems} ${totalItems === 1 ? 'item' : 'items'}`
        }
        availabilitySummary={[
          unitTechBase,
          unitYear ? `Available in ${unitYear}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        compactAvailabilitySummary={getCompactAvailabilitySummary(
          unitTechBase,
          unitYear,
        )}
        sortControls={
          <div className="flex flex-col gap-1">
            {(['name', 'weight', 'criticalSlots'] as const).map((column) =>
              sortButton(
                column,
                column === 'name'
                  ? 'Name'
                  : column === 'weight'
                    ? 'Weight'
                    : 'Slots',
              ),
            )}
          </div>
        }
      />
      <div
        className={workbenchStyles.catalogViewport}
        data-more-below={hasMoreBelow}
      >
        <div
          ref={scrollRef}
          className={`bg-surface-deep ${workbenchStyles.catalogScroll}`}
          aria-busy={isLoading}
          data-testid="equipment-catalog-scroll"
        >
          <div
            className={`${workbenchStyles.catalogColumns} ${workbenchStyles.catalogHeader}`}
            aria-label="Sort equipment columns"
          >
            {sortButton('name', 'Name', 'name')}
            <span data-catalog-column="damage">Dmg</span>
            <span
              data-catalog-column="range"
              title="Short / medium / long range in hexes"
              aria-label="Range in hexes (short / medium / long)"
            >
              Range (hex)
            </span>
            <span data-catalog-column="minimumRange" title="Minimum range">
              Min
            </span>
            <span data-catalog-column="heat">Heat</span>
            {sortButton('weight', 'Tons', 'weight')}
            {sortButton('criticalSlots', 'Slots', 'criticalSlots')}
            <span data-catalog-column="actions" />
          </div>
          {isLoading ? (
            <LoadingState message="Loading equipment..." />
          ) : paginatedEquipment.length === 0 ? (
            <div className="p-3">
              <EmptyState
                title="No equipment found"
                message="Try a shorter search or clear the filters."
                action={
                  <Button type="button" onClick={browser.clearFilters}>
                    Clear Filters
                  </Button>
                }
              />
            </div>
          ) : (
            <ul>
              {paginatedEquipment.map((equipment) => {
                const entryKey = JSON.stringify([
                  equipment.id,
                  equipment.category,
                  equipment.techBase,
                ]);
                return (
                  <EquipmentCatalogCard
                    key={entryKey}
                    equipment={equipment}
                    techTwin={twins.has(equipment.id)}
                    troop={troops.get(equipment.id)}
                    mountedCount={unit?.mountedCounts.get(equipment.id)}
                    remainingWeight={unit?.remainingWeight}
                    expanded={selectedId === entryKey}
                    readOnly={readOnly}
                    limitNoteId={atLimitNoteId}
                    onInspect={() => inspect(entryKey)}
                    onAdd={() => add(equipment)}
                    onAddAndPlace={
                      onAddAndPlace ? () => onAddAndPlace(equipment) : undefined
                    }
                  />
                );
              })}
            </ul>
          )}
          {!isLoading && totalItems > 0 && currentPage === lastPage && (
            <p className={workbenchStyles.catalogEnd}>
              End of results · {totalItems}{' '}
              {totalItems === 1 ? 'item' : 'items'}
            </p>
          )}
        </div>
      </div>
      {/* Above the pager, so on phones the pager stays pinned to the Loadout bar. */}
      <p
        role="status"
        aria-atomic="true"
        className={
          showFeedback || readOnly
            ? 'text-text-theme-secondary shrink-0 px-3 py-1 text-xs'
            : 'sr-only'
        }
      >
        {showFeedback && <span key={feedback.count}>{feedback.message}</span>}
        {readOnly && 'Read-only: equipment can be inspected but not added.'}
      </p>
      {totalPages > 1 && (
        <div
          className={`border-border-theme flex min-h-12 shrink-0 items-center justify-between gap-2 border-t px-3 ${workbenchStyles.catalogFooter}`}
          data-testid="equipment-pagination"
        >
          {/* The page line alone: paging is the list's navigation, so no
              scroll cue sits beside it. The item count is in the summary line
              above the list. */}
          <span className="text-text-theme-secondary min-w-0 text-xs">
            Page {Math.min(currentPage, lastPage)} of {lastPage}
          </span>
          <div className="flex gap-1">
            <Button
              aria-label="First page"
              className="pointer-coarse:min-w-11"
              disabled={isLoading || currentPage <= 1}
              onClick={() => browser.setPage(1)}
            >
              <AppIcon name="chevrons-left" size="inline" aria-hidden="true" />
            </Button>
            <Button
              aria-label="Previous page"
              className="pointer-coarse:min-w-11"
              disabled={isLoading || currentPage <= 1}
              onClick={() => browser.setPage(Math.max(1, currentPage - 1))}
            >
              <AppIcon name="chevron-left" size="inline" aria-hidden="true" />
            </Button>
            <Button
              aria-label="Next page"
              className="pointer-coarse:min-w-11"
              disabled={isLoading || currentPage >= lastPage}
              onClick={() =>
                browser.setPage(Math.min(lastPage, currentPage + 1))
              }
            >
              <AppIcon name="chevron-right" size="inline" aria-hidden="true" />
            </Button>
            <Button
              aria-label="Last page"
              className="pointer-coarse:min-w-11"
              disabled={isLoading || currentPage >= lastPage}
              onClick={() => browser.setPage(lastPage)}
            >
              <AppIcon name="chevrons-right" size="inline" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
      {totalPages <= 1 && hasMoreBelow && (
        <div
          className={`border-border-theme shrink-0 border-t px-3 ${workbenchStyles.catalogFooter}`}
        >
          <MoreBelowCue visible label={SCROLL_HINT} />
        </div>
      )}
    </section>
  );
}
