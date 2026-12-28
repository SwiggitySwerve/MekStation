import { useEffect, useRef } from 'react';

import { Button, Notice } from '@/components/ui';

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

  const count = selectedIds.size;
  const allSelected = matching.every((unit) => selectedIds.has(unit.id));
  if (units.length === 0 || (count === 0 && allSelected)) return null;
  const exportSelected = () =>
    void exportUnits(units.filter((unit) => selectedIds.has(unit.id)));

  return (
    <div
      role="region"
      aria-label="Selection"
      className={`mb-4 ${count > 0 ? 'border-accent bg-accent/10 rounded-control border p-3' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {count > 0 && (
          <span className="text-text-theme-primary mr-auto font-semibold">
            {count} Selected
          </span>
        )}
        {!allSelected && (
          <Button
            onClick={() =>
              onChange(
                new Set([...selectedIds, ...matching.map((unit) => unit.id)]),
              )
            }
          >
            Select All
          </Button>
        )}
        {count > 0 && (
          <>
            <Button onClick={() => onChange(new Set<string>())}>
              Clear Selection
            </Button>
            <Button
              isLoading={state.status === 'exporting'}
              onClick={exportSelected}
            >
              Export Selected
            </Button>
          </>
        )}
      </div>
      {state.status === 'exporting' && (
        <p role="status" className="mt-2 text-sm">
          Exporting {state.done} of {state.total}…
        </p>
      )}
      {state.status === 'failed' && (
        <Notice
          className="mt-2"
          title="Nothing was exported. These designs could not be read:"
          action={<Button onClick={exportSelected}>Try Again</Button>}
        >
          <ul className="list-disc pl-4">
            {state.failed.map((name, index) => (
              <li key={`${index}-${name}`} className="break-words">
                {name}
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  );
}
