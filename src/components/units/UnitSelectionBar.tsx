import { useEffect, useRef } from 'react';

import { Button } from '@/components/ui';

import { useUnitBatchExport, type ExportTarget } from './useUnitBatchExport';

/**
 * The selection count and its actions over the library list, with the export's
 * progress or failure. The page owns `selectedIds`; an id that `units` no
 * longer holds is removed from it here.
 */
export function UnitSelectionBar({
  units,
  matching,
  selectedIds,
  onChange,
}: {
  /** Every saved design, in the order an export writes them. */
  readonly units: readonly ExportTarget[];
  /** The designs matching the current filters, over all pages. */
  readonly matching: readonly ExportTarget[];
  readonly selectedIds: ReadonlySet<string>;
  readonly onChange: (next: ReadonlySet<string>) => void;
}): React.ReactElement | null {
  const { state, exportUnits, reset } = useUnitBatchExport();

  useEffect(() => {
    const known = new Set(units.map((unit) => unit.id));
    const kept = Array.from(selectedIds).filter((id) => known.has(id));
    if (kept.length !== selectedIds.size) onChange(new Set(kept));
  }, [units, selectedIds, onChange]);

  // An export failure describes the selection it was made from.
  const resetExport = useRef(reset);
  useEffect(() => {
    resetExport.current();
  }, [selectedIds]);

  if (units.length === 0) return null;
  const count = selectedIds.size;
  const exportSelected = () =>
    void exportUnits(units.filter((unit) => selectedIds.has(unit.id)));

  return (
    <div
      role="region"
      aria-label="Selection"
      className={`mb-4 rounded-lg border p-3 ${
        count > 0
          ? 'border-accent bg-accent/10'
          : 'border-border-theme-subtle/50 bg-surface-base/40'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-text-theme-primary mr-auto font-semibold">
          {count} Selected
        </span>
        <Button
          size="sm"
          disabled={matching.every((unit) => selectedIds.has(unit.id))}
          onClick={() =>
            onChange(
              new Set([...selectedIds, ...matching.map((unit) => unit.id)]),
            )
          }
        >
          Select All
        </Button>
        <Button
          size="sm"
          disabled={count === 0}
          onClick={() => onChange(new Set<string>())}
        >
          Clear Selection
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={count === 0}
          isLoading={state.status === 'exporting'}
          onClick={exportSelected}
        >
          Export Selected
        </Button>
      </div>
      {state.status === 'exporting' && (
        <p role="status" className="mt-2 text-sm">
          Exporting {state.done} of {state.total}…
        </p>
      )}
      {state.status === 'failed' && (
        <div role="alert" className="mt-2 space-y-2 text-sm">
          <p className="font-medium text-red-400">
            Nothing was exported. These designs could not be read:
          </p>
          <ul className="list-disc pl-5">
            {state.failed.map((name, index) => (
              <li key={`${index}-${name}`} className="break-words">
                {name}
              </li>
            ))}
          </ul>
          <Button size="sm" onClick={exportSelected}>
            Try Again
          </Button>
        </div>
      )}
    </div>
  );
}
