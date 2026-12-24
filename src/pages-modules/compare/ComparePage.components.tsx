import type { ComparisonUnit } from '@/pages-modules/compare/compareFetch';

import { EmptyState, IconButton, LoadingState, Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { NoStockMatches } from '@/pages-modules/compare/DesignCompareNotice';
import { enumWords } from '@/pages-modules/units/unitWords';
import { IUnitDetails, calculateTotalArmor } from '@/types/pages';
import { calculateRunMP } from '@/utils/construction/movementCalculations';
import { unitTechLabel } from '@/utils/unit/unitTechLabel';

interface ICompareSearchResultsProps {
  catalogStatus: 'loading' | 'ready' | 'error';
  filteredCatalog: ComparisonUnit[];
  loadingUnits: Set<string>;
  onAddUnit: (unit: ComparisonUnit) => void;
  searchTerm: string;
  selectedUnits: IUnitDetails[];
}

export function CompareSearchResults({
  catalogStatus,
  filteredCatalog,
  loadingUnits,
  onAddUnit,
  searchTerm,
  selectedUnits,
}: ICompareSearchResultsProps): React.ReactElement | null {
  if (catalogStatus === 'error') {
    return (
      <Notice className="mt-1">Could not load units. Refresh to retry.</Notice>
    );
  }
  if (catalogStatus === 'loading') {
    return <LoadingState message="Loading units…" />;
  }
  if (!searchTerm) {
    return null;
  }

  if (filteredCatalog.length === 0) {
    return <NoStockMatches />;
  }

  return (
    <div className="bg-surface-base border-border-theme mt-2 max-h-[45dvh] overflow-y-auto rounded-xl border">
      <ul className="divide-border-theme/50 divide-y">
        {filteredCatalog.map((unit) => {
          const isLoading = loadingUnits.has(unit.id);
          const isAdded = selectedUnits.some((u) => u.id === unit.id);

          return (
            <li key={unit.id}>
              <button
                onClick={() => onAddUnit(unit)}
                disabled={isLoading || isAdded}
                className="hover:bg-surface-raised/50 active:bg-surface-raised min-h-[44px] w-full px-4 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                aria-label={`Add ${unit.name} to comparison`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <div className="text-text-theme-primary font-medium">
                      {unit.name}
                    </div>
                    <div className="text-text-theme-secondary text-sm">
                      {unit.tonnage}t - {unitTechLabel(unit)}
                    </div>
                  </div>
                  {isLoading ? (
                    <AppIcon name="loader" className="animate-spin" />
                  ) : isAdded ? (
                    <span className="shrink-0 text-sm text-emerald-400">
                      Added
                    </span>
                  ) : (
                    <span className="shrink-0 text-sm text-violet-400">
                      + Add
                    </span>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface ComparisonGridProps {
  onRemoveUnit: (id: string) => void;
  selectedUnits: IUnitDetails[];
}

export function ComparisonGrid({
  onRemoveUnit,
  selectedUnits,
  maxCompare,
}: ComparisonGridProps & { maxCompare: number }): React.ReactElement {
  if (selectedUnits.length === 0) {
    return (
      <EmptyState
        icon={<AppIcon name="compare" size="hero" />}
        title="No Units Selected"
        message={`Compare up to ${maxCompare} units`}
      />
    );
  }

  return (
    <ComparisonTable
      onRemoveUnit={onRemoveUnit}
      selectedUnits={selectedUnits}
    />
  );
}

interface CompareSlotsHintProps {
  id: string;
  maxCompare: number;
  selectedCount: number;
}

export function CompareSlotsHint({
  id,
  maxCompare,
  selectedCount,
}: CompareSlotsHintProps): React.ReactElement | null {
  if (selectedCount === 0) return null;

  const remaining = maxCompare - selectedCount;

  return (
    <p id={id} className="text-text-theme-secondary text-center text-sm">
      {remaining > 0
        ? `You can add ${remaining} more unit${remaining > 1 ? 's' : ''} to compare`
        : `${maxCompare} units is the most. Remove one to add another.`}
    </p>
  );
}

const COMPARE_ROWS: ReadonlyArray<{
  label: string;
  mono?: boolean;
  value: (unit: IUnitDetails) => string | number;
}> = [
  { label: 'Tonnage', mono: true, value: (u) => `${u.tonnage}t` },
  { label: 'Walk MP', mono: true, value: (u) => u.movement?.walk || '--' },
  {
    label: 'Run MP',
    mono: true,
    value: (u) =>
      u.movement?.walk ? calculateRunMP(u.movement.walk, u.armor?.type) : '--',
  },
  { label: 'Jump MP', mono: true, value: (u) => u.movement?.jump || 0 },
  {
    label: 'Engine',
    value: (u) =>
      u.engine ? `${enumWords(u.engine.type)} ${u.engine.rating}` : '--',
  },
  {
    label: 'Heat Sinks',
    value: (u) =>
      u.heatSinks
        ? `${u.heatSinks.count} ${enumWords(u.heatSinks.type)}`
        : '--',
  },
  {
    label: 'Armor Type',
    value: (u) => (u.armor?.type ? enumWords(u.armor.type) : '--'),
  },
  {
    label: 'Total Armor',
    mono: true,
    value: (u) => (u.armor ? `${calculateTotalArmor(u.armor)} pts` : '--'),
  },
];

/** On a phone each stat's name sits on its own line above the units' values. */
const ROW_CLASSES =
  'grid grid-cols-[repeat(var(--units),minmax(0,1fr))] md:table-row';
const CELL_CLASSES = 'min-w-0 px-2 py-1 text-left md:px-4 md:py-3';

function ComparisonTable({
  onRemoveUnit,
  selectedUnits,
}: ComparisonGridProps): React.ReactElement {
  return (
    <div
      className="bg-surface-base/30 border-border-theme-subtle overflow-hidden rounded-xl border [overflow-wrap:anywhere] md:p-6"
      style={{ '--units': selectedUnits.length } as React.CSSProperties}
    >
      <table className="block w-full text-sm md:table md:table-fixed md:text-base">
        <thead className="bg-surface-base block md:table-header-group">
          <tr className={ROW_CLASSES}>
            <th
              className={`${CELL_CLASSES} text-text-theme-secondary font-medium max-md:hidden md:w-40`}
            >
              Stat
            </th>
            {selectedUnits.map((unit) => (
              <th
                key={unit.id}
                className={`${CELL_CLASSES} py-2 align-top md:py-3`}
              >
                <div className="flex flex-col items-start justify-between gap-1 md:flex-row">
                  <div className="min-w-0">
                    <div className="text-text-theme-primary font-semibold">
                      {unit.name || `${unit.chassis} ${unit.model}`}
                    </div>
                    <div className="text-text-theme-secondary text-sm font-normal">
                      {unit.techBase && enumWords(unit.techBase)}
                    </div>
                  </div>
                  <RemoveUnitButton onRemoveUnit={onRemoveUnit} unit={unit} />
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-border-theme/50 block divide-y md:table-row-group">
          {COMPARE_ROWS.map((row) => (
            <tr key={row.label} className={ROW_CLASSES}>
              <th
                scope="row"
                className={`${CELL_CLASSES} text-text-theme-secondary col-span-full pb-0 font-normal max-md:text-xs md:pb-3`}
              >
                {row.label}
              </th>
              {selectedUnits.map((unit) => (
                <td
                  key={unit.id}
                  className={`${CELL_CLASSES} text-text-theme-primary ${row.mono ? 'font-mono' : ''}`}
                >
                  {row.value(unit)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface RemoveUnitButtonProps {
  onRemoveUnit: (id: string) => void;
  unit: IUnitDetails;
}

function RemoveUnitButton({
  onRemoveUnit,
  unit,
}: RemoveUnitButtonProps): React.ReactElement {
  return (
    <IconButton
      icon="close"
      label={`Remove ${unit.name || unit.chassis} from comparison`}
      onClick={() => onRemoveUnit(unit.id)}
      className="h-11 w-11 md:-mt-2 md:-mr-2"
    />
  );
}
