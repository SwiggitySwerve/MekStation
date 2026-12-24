import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import type {
  UnitEntry,
  UnitSelection,
} from '@/pages-modules/units/list.types';

import { Badge, Card, TechBaseBadge } from '@/components/ui';
import {
  getUnitTypeDisplay,
  getWeightClassDisplay,
} from '@/pages-modules/units/list.constants';
import {
  customUnitDesignCacheKey,
  projectCustomUnitListCard,
} from '@/pages-modules/units/list.projection';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { getTechBaseDisplay } from '@/utils/techBase';

interface ViewProps {
  units: UnitEntry[];
  /** Without it the view offers no checkboxes. */
  readonly selection?: UnitSelection;
}

interface CardListViewProps extends ViewProps {
  /** Optional preloaded custom unit designs keyed by unit id. */
  readonly designsById?: Readonly<Record<string, unknown>>;
  /** Optional loader override (defaults to `customUnitApiService.getById`). */
  readonly loadUnitDesign?: (id: string) => Promise<unknown>;
}

/**
 * One unit's checkbox. The click stops at the label, so a clickable card or
 * row around it does not open the unit.
 */
function SelectUnitCheckbox({
  unit,
  selection,
}: {
  readonly unit: UnitEntry;
  readonly selection: UnitSelection;
}): React.ReactElement {
  return (
    <label
      className="flex min-h-11 min-w-11 flex-shrink-0 cursor-pointer items-center justify-center"
      onClick={(event) => event.stopPropagation()}
    >
      <input
        type="checkbox"
        className="accent-accent h-5 w-5 cursor-pointer"
        aria-label={`Select ${unit.chassis} ${unit.variant}`}
        checked={selection.selectedIds.has(unit.id)}
        onChange={() => {
          const next = new Set(selection.selectedIds);
          if (!next.delete(unit.id)) next.add(unit.id);
          selection.onChange(next);
        }}
      />
    </label>
  );
}

export function UnitGridView({
  units,
  selection,
}: ViewProps): React.ReactElement {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {units.map((unit) => {
        const typeDisplay = getUnitTypeDisplay(unit.unitType);
        const weightDisplay = getWeightClassDisplay(unit.weightClass);

        const selected = selection?.selectedIds.has(unit.id);

        return (
          // The checkbox sits beside the link, never inside it.
          <div key={unit.id} className="flex min-w-0 items-start gap-1">
            {selection && (
              <SelectUnitCheckbox unit={unit} selection={selection} />
            )}
            <Link
              href={`/units/${encodeURIComponent(unit.id)}`}
              className="min-w-0 flex-1"
            >
              <div
                className={`group bg-surface-base/40 hover:bg-surface-base/60 hover:border-accent/50 cursor-pointer rounded-lg border p-3 transition-all ${
                  selected ? 'border-accent' : 'border-border-theme-subtle/50'
                }`}
              >
                <div className="mb-2 flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-text-theme-primary group-hover:text-accent/90 line-clamp-1 text-sm leading-tight font-medium">
                      {unit.chassis}
                    </h3>
                    <p className="text-text-theme-secondary truncate text-xs">
                      {unit.variant}
                    </p>
                  </div>
                  <TechBaseBadge
                    techBase={unit.techBase}
                    isMixedTech={unit.isMixedTech}
                  />
                </div>

                <div className="text-text-theme-secondary mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className={`font-medium ${weightDisplay.color}`}>
                    {unit.tonnage}t
                  </span>
                  <span className={weightDisplay.color}>
                    {weightDisplay.label}
                  </span>
                </div>

                <Badge
                  variant={
                    typeDisplay.badgeVariant as
                      | 'emerald'
                      | 'teal'
                      | 'slate'
                      | 'violet'
                      | 'amber'
                      | 'sky'
                      | 'cyan'
                      | 'fuchsia'
                      | 'rose'
                      | 'lime'
                      | 'yellow'
                  }
                  size="sm"
                >
                  {typeDisplay.label}
                </Badge>
              </div>
            </Link>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Compact custom-unit list view.
 *
 * `UnitEntry` (from `GET /api/units/custom`) intentionally omits full design
 * payloads and cached BV. Rather than fabricating `0` BV or `0/0/0` movement,
 * this view loads full
 * saved designs for the visible page via `customUnitApiService.getById` and
 * projects verified BV (`bvAdapter.calculateUnitBV`) or explicit `Unavailable`.
 */
export function UnitCardListView({
  units,
  selection,
  designsById,
  loadUnitDesign,
}: CardListViewProps): React.ReactElement {
  const router = useRouter();
  const [loadedDesigns, setLoadedDesigns] = useState<
    Readonly<Record<string, unknown>>
  >({});

  useEffect(() => {
    const loader = loadUnitDesign ?? customUnitApiService.getById;
    const pendingUnits = units.filter((unit) => {
      if (designsById && unit.id in designsById) return false;
      const key = customUnitDesignCacheKey(unit);
      return !(key in loadedDesigns);
    });

    if (pendingUnits.length === 0) return;

    let cancelled = false;
    void Promise.all(
      pendingUnits.map(async (unit) => {
        const key = customUnitDesignCacheKey(unit);
        try {
          const design = await loader(unit.id);
          return [key, design ?? null] as const;
        } catch {
          return [key, null] as const;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      setLoadedDesigns((prev) => {
        const next: Record<string, unknown> = { ...prev };
        for (const [key, value] of entries) {
          next[key] = value;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [units, designsById, loadUnitDesign, loadedDesigns]);

  return (
    <div className="space-y-2">
      {units.map((unit) => {
        const weightDisplay = getWeightClassDisplay(unit.weightClass);
        const { variant: techBadgeVariant, label: techLabel } =
          getTechBaseDisplay(unit.techBase);
        const cacheKey = customUnitDesignCacheKey(unit);
        const hasPreloaded = Boolean(designsById && unit.id in designsById);
        const hasLoaded = cacheKey in loadedDesigns;
        const design = hasPreloaded
          ? designsById?.[unit.id]
          : loadedDesigns[cacheKey];
        const projection = projectCustomUnitListCard(
          design,
          !hasPreloaded && !hasLoaded,
        );

        return (
          <Card
            key={unit.id}
            variant="interactive"
            onClick={() => router.push(`/units/${encodeURIComponent(unit.id)}`)}
            className={`group ${
              selection?.selectedIds.has(unit.id) ? '!border-accent' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 sm:gap-4">
              {selection && (
                <SelectUnitCheckbox unit={unit} selection={selection} />
              )}
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-x-2">
                  <h3 className="text-text-theme-primary truncate font-semibold">
                    {`${unit.chassis} ${unit.variant}`}
                  </h3>
                  <Badge variant={techBadgeVariant} size="sm">
                    {techLabel}
                  </Badge>
                </div>

                <div className="text-text-theme-secondary flex items-center gap-3 text-sm">
                  <span className="text-text-theme-muted font-medium">
                    {weightDisplay.label}
                  </span>
                  <span className="text-border-theme-subtle">|</span>
                  <span className="font-mono">{unit.tonnage}t</span>
                  {projection.movementLabel !== null && (
                    <>
                      <span className="text-border-theme-subtle">|</span>
                      <span className="text-text-theme-muted font-mono">
                        {projection.movementLabel}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                <Badge variant="muted" size="sm">
                  {unit.rulesLevel}
                </Badge>

                <div className="text-right">
                  <div className="text-text-theme-muted text-xs tracking-wide uppercase">
                    BV
                  </div>
                  {projection.battleValue.status === 'available' ? (
                    <div className="text-accent font-mono font-bold">
                      {projection.battleValue.value.toLocaleString()}
                    </div>
                  ) : projection.battleValue.status === 'loading' ? (
                    <div
                      className="text-text-theme-muted font-mono text-sm"
                      aria-label="Loading Battle Value"
                    >
                      …
                    </div>
                  ) : (
                    <div className="text-text-theme-muted text-sm font-medium">
                      Unavailable
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

interface TableViewProps extends ViewProps {
  /** Full-document navigation to a unit detail route (test seam). */
  readonly navigate?: (href: string) => void;
}

const INTERACTIVE_ROW_TARGET =
  'a, button, input, select, textarea, [role="button"], [role="link"]';

function isPlainPrimaryClick(event: React.MouseEvent): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.shiftKey
  );
}

function assignLocation(href: string): void {
  window.location.assign(href);
}

export function UnitTableView({
  units,
  selection,
  navigate = assignLocation,
}: TableViewProps): React.ReactElement {
  return (
    <div className="bg-surface-base/30 border-border-theme-subtle/50 overflow-hidden rounded-lg border">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-surface-base/60 border-border-theme-subtle/50 border-b">
              {selection && (
                <th className="w-11 px-1 py-2">
                  <span className="sr-only">Select</span>
                </th>
              )}
              <th className="text-text-theme-secondary px-3 py-2 text-left text-xs font-semibold tracking-wider uppercase">
                Unit
              </th>
              <th className="text-text-theme-secondary px-3 py-2 text-left text-xs font-semibold tracking-wider uppercase">
                Type
              </th>
              <th className="text-text-theme-secondary px-3 py-2 text-center text-xs font-semibold tracking-wider uppercase">
                Tech
              </th>
              <th className="text-text-theme-secondary px-3 py-2 text-right text-xs font-semibold tracking-wider uppercase">
                Tons
              </th>
              <th className="text-text-theme-secondary px-3 py-2 text-left text-xs font-semibold tracking-wider uppercase">
                Class
              </th>
              <th className="text-text-theme-secondary px-3 py-2 text-left text-xs font-semibold tracking-wider uppercase">
                Era
              </th>
            </tr>
          </thead>
          <tbody className="divide-border-theme-subtle/30 divide-y">
            {units.map((unit) => {
              const typeDisplay = getUnitTypeDisplay(unit.unitType);
              const weightDisplay = getWeightClassDisplay(unit.weightClass);
              const href = `/units/${encodeURIComponent(unit.id)}`;

              return (
                <tr
                  key={unit.id}
                  className={`hover:bg-surface-raised/20 cursor-pointer transition-colors ${
                    selection?.selectedIds.has(unit.id) ? 'bg-accent/10' : ''
                  }`}
                  onClick={(event) => {
                    if (!isPlainPrimaryClick(event)) return;
                    const target = event.target as Element;
                    if (target.closest(INTERACTIVE_ROW_TARGET)) return;
                    navigate(href);
                  }}
                >
                  {selection && (
                    // A near miss beside the checkbox must not open the unit.
                    <td
                      className="px-1"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <SelectUnitCheckbox unit={unit} selection={selection} />
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <Link
                      href={href}
                      onClick={(event) => {
                        if (!isPlainPrimaryClick(event)) return;
                        event.preventDefault();
                        navigate(href);
                      }}
                      className="focus-visible:ring-accent rounded-sm focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <span className="text-text-theme-primary font-medium">
                        {unit.chassis}
                      </span>{' '}
                      <span className="text-text-theme-secondary">
                        {unit.variant}
                      </span>
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <Badge
                      variant={
                        typeDisplay.badgeVariant as
                          | 'emerald'
                          | 'teal'
                          | 'slate'
                          | 'violet'
                          | 'amber'
                          | 'sky'
                          | 'cyan'
                          | 'fuchsia'
                          | 'rose'
                          | 'lime'
                          | 'yellow'
                      }
                      size="sm"
                    >
                      {typeDisplay.label}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <TechBaseBadge
                      techBase={unit.techBase}
                      isMixedTech={unit.isMixedTech}
                    />
                  </td>
                  <td className="text-text-theme-primary/80 px-3 py-2 text-right font-mono">
                    {unit.tonnage}
                  </td>
                  <td className={`px-3 py-2 ${weightDisplay.color}`}>
                    {weightDisplay.label}
                  </td>
                  <td className="text-text-theme-secondary px-3 py-2">
                    {unit.era}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
