import { useEffect, useState } from 'react';

import { Button } from '@/components/ui';
import {
  validateSavedDesignIndex,
  type SavedDesignOption,
} from '@/services/units/savedDesignIndex';
import { plural } from '@/utils/formatting/plural';

export function SavedDesignPicker({
  loadSavedDesignIndex,
  excluded = [],
  onAdd,
  latestYear = Infinity,
}: {
  loadSavedDesignIndex: () => Promise<readonly unknown[]>;
  /** Designs already picked, which the list leaves out. */
  excluded?: readonly string[];
  onAdd: (
    name: string,
    tonnage: number,
    unitRef: string,
    sourceVersion: number | undefined,
    year: number | undefined,
  ) => void;
  /** Designs built after this year are not listed. */
  latestYear?: number;
}): React.ReactElement {
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    options: readonly SavedDesignOption[];
    rejected: number;
  }>({ status: 'loading', options: [], rejected: 0 });
  useEffect(() => {
    let live = true;
    setState({ status: 'loading', options: [], rejected: 0 });
    void loadSavedDesignIndex()
      .then((rows) => {
        if (!live) return;
        const mapped = validateSavedDesignIndex(rows);
        setState({
          status: 'ready',
          options: mapped.options,
          rejected: mapped.rejected.length,
        });
      })
      .catch(() => {
        if (live) setState({ status: 'error', options: [], rejected: 0 });
      });
    return () => {
      live = false;
    };
  }, [tick, loadSavedDesignIndex]);
  const { status, rejected } = state;
  const options = state.options.filter(({ year = 0 }) => year <= latestYear);
  const later = state.options.length - options.length;
  const open = options.filter((option) => !excluded.includes(option.id));
  const statusMessage =
    status === 'loading'
      ? 'Loading saved designs'
      : status === 'error'
        ? 'Saved designs unavailable'
        : options.length === 0
          ? later > 0
            ? `No saved designs built by ${latestYear}`
            : 'No saved designs'
          : open.length === 0
            ? 'Every saved design is already picked'
            : rejected > 0
              ? `${plural(rejected, 'saved design')} unavailable`
              : `${plural(open.length, 'saved design')} ready`;
  return (
    <div className="mb-4">
      <h3 className="text-text-theme-primary mb-2 text-sm font-semibold">
        Saved Designs
      </h3>
      <p className="text-text-theme-muted mb-2 text-xs" role="status">
        {statusMessage}
      </p>
      {status === 'error' ? (
        <Button
          variant="secondary"
          aria-label="Try Again: Saved Designs"
          onClick={() => setTick((value) => value + 1)}
        >
          Try Again
        </Button>
      ) : null}
      {status === 'ready' && open.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {open.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-label={`Add saved design ${option.name}`}
              data-testid={`add-saved-design-${option.id}`}
              onClick={() =>
                onAdd(
                  option.name,
                  option.tonnage,
                  option.id,
                  option.currentVersion,
                  option.year,
                )
              }
              className="border-edge-press bg-surface-deep hover:border-accent/50 rounded-control flex items-center gap-3 border p-3 text-left"
            >
              {option.tonnage > 0 && (
                <span className="text-accent text-sm font-semibold">
                  {option.tonnage}t
                </span>
              )}
              <span className="text-text-theme-primary text-sm font-normal">
                {option.name}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
