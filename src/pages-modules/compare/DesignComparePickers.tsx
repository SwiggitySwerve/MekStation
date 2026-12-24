/**
 * Choose the saved design, its saved version and the base to compare with.
 * Every choice navigates, so the URL is the single source of the selection.
 *
 * The choices sit in one disclosure: open while something is missing or
 * failed, folded to a single "Change Units" row once a result is ready. A
 * base kind is marked pressed only when the URL applies it; opening the stock
 * or saved-design chooser marks that button expanded, never pressed.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import type { ComparisonUnit } from '@/pages-modules/compare/compareFetch';

import { UNIT_FAMILY_LABELS } from '@/components/compendium/units/units.constants';
import { Button, Input, Select } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { NoStockMatches } from '@/pages-modules/compare/DesignCompareNotice';
import {
  buildDesignCompareHref,
  type DesignCompareBase,
  type ISavedDesignRef,
} from '@/pages-modules/compare/designCompareRoute';
import { USABLE_UNIT_FAMILIES, type UnitFamily } from '@/types/unit/UnitIndex';

export interface ISavedDesignOption {
  readonly id: string;
  readonly label: string;
  readonly currentVersion: number;
}

export type Listing<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly items: readonly T[] };

/**
 * `attention`: nothing chosen, no base, or a load failed, so the pickers
 * open. `ready`: a result shows, so they fold. `pending`: a result is loading
 * and the pickers stay as they are.
 */
export type PickerState = 'attention' | 'pending' | 'ready';

export interface DesignComparePickersProps {
  readonly state: PickerState;
  readonly savedDesigns: Listing<ISavedDesignOption>;
  readonly versions: Listing<number> | null;
  readonly design: ISavedDesignRef | null;
  readonly base: DesignCompareBase;
  /** Searches one catalog family, as `/api/catalog` does. */
  readonly searchStock: (
    term: string,
    family: UnitFamily,
  ) => Promise<readonly ComparisonUnit[]>;
  readonly onNavigate: (href: string) => void;
}

type BaseKind = DesignCompareBase['kind'];

const BASE_KINDS: ReadonlyArray<{ kind: BaseKind; label: string }> = [
  { kind: 'lineage', label: 'Original' },
  { kind: 'stock', label: 'Stock' },
  { kind: 'custom', label: 'Saved' },
];

const FAMILY_OPTIONS = USABLE_UNIT_FAMILIES.map((family) => ({
  value: family,
  label: UNIT_FAMILY_LABELS[family],
}));

interface IStockSearchProps {
  readonly id: string;
  readonly initialFamily: UnitFamily;
  readonly searchStock: DesignComparePickersProps['searchStock'];
  readonly onPick: (id: string, family: UnitFamily) => void;
}

function StockSearch({
  id,
  initialFamily,
  searchStock,
  onPick,
}: IStockSearchProps): React.ReactElement {
  const [family, setFamily] = useState<UnitFamily>(initialFamily);
  const [term, setTerm] = useState('');
  const [state, setState] = useState<Listing<ComparisonUnit> | null>(null);

  useEffect(() => {
    const query = term.trim();
    if (!query) {
      setState(null);
      return;
    }
    let live = true;
    setState({ status: 'loading' });
    const timer = setTimeout(() => {
      searchStock(query, family).then(
        (items) =>
          live && setState({ status: 'ready', items: items.slice(0, 10) }),
        () =>
          live &&
          setState({ status: 'error', message: 'Stock search failed.' }),
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [term, family, searchStock]);

  return (
    <div id={id} className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)]">
        <Select
          aria-label="Unit Family"
          value={family}
          options={FAMILY_OPTIONS}
          onChange={(event) => {
            const next = USABLE_UNIT_FAMILIES.find(
              (f) => f === event.target.value,
            );
            if (next) setFamily(next);
          }}
        />
        <Input
          type="text"
          value={term}
          placeholder="Search stock units"
          aria-label="Search Stock Units"
          onChange={(event) => setTerm(event.target.value)}
        />
      </div>
      {state?.status === 'loading' && (
        <p className="text-text-theme-secondary text-sm">Searching...</p>
      )}
      {state?.status === 'error' && (
        <p role="alert" className="text-sm text-red-300">
          {state.message}
        </p>
      )}
      {state?.status === 'ready' &&
        (state.items.length === 0 ? (
          <NoStockMatches />
        ) : (
          <ul
            aria-label="Stock units"
            className="divide-border-theme/50 border-border-theme divide-y rounded-lg border"
          >
            {state.items.map((entry) => (
              <li key={`${entry.family ?? family}:${entry.id}`}>
                <button
                  type="button"
                  className="hover:bg-surface-raised/50 flex min-h-[44px] w-full items-baseline justify-between gap-2 px-3 py-2 text-left text-sm"
                  onClick={() => onPick(entry.id, entry.family ?? family)}
                >
                  <span className="text-text-theme-primary min-w-0 break-words">
                    {entry.name}
                  </span>
                  <span className="text-text-theme-secondary shrink-0 tabular-nums">
                    {entry.tonnage}t
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

/**
 * Opens on `attention` and folds on `ready`, decided during render so the
 * panel never paints in its old state. When it folds with focus inside, focus
 * moves to the summary before the browser drops it on the page.
 */
function useFoldOnReady(state: PickerState) {
  const panelRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(state === 'attention');
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state === 'attention') setOpen(true);
    if (state === 'ready') setOpen(false);
  }

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const active = document.activeElement;
    if (
      state === 'ready' &&
      panel &&
      !panel.open &&
      active instanceof Node &&
      active !== summaryRef.current &&
      panel.contains(active)
    ) {
      summaryRef.current?.focus();
    }
  }, [state]);

  return { panelRef, summaryRef, open, setOpen };
}

export function DesignComparePickers({
  state,
  savedDesigns,
  versions,
  design,
  base,
  searchStock,
  onNavigate,
}: DesignComparePickersProps): React.ReactElement {
  const { panelRef, summaryRef, open, setOpen } = useFoldOnReady(state);
  const chooserId = useId();
  const [editing, setEditing] = useState<BaseKind>(base.kind);
  useEffect(() => setEditing(base.kind), [base.kind]);

  const designs = savedDesigns.status === 'ready' ? savedDesigns.items : [];
  const stockFamily: UnitFamily =
    (base.kind === 'stock' ? base.family : undefined) ?? 'battlemechs';
  const go = (nextDesign: ISavedDesignRef, nextBase: DesignCompareBase) =>
    onNavigate(buildDesignCompareHref(nextDesign, nextBase));

  return (
    <details
      ref={panelRef}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      data-testid="design-compare-pickers"
      className="group bg-surface-base/30 border-border-theme-subtle rounded-xl border"
    >
      <summary
        ref={summaryRef}
        className="text-text-theme-primary focus-visible:ring-accent flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
      >
        {state === 'attention' ? 'Choose Units' : 'Change Units'}
        <AppIcon
          name="chevron-down"
          size="inline"
          className="shrink-0 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="border-border-theme-subtle grid gap-3 border-t p-3 lg:grid-cols-2">
        {savedDesigns.status === 'error' ? (
          <p role="alert" className="text-sm text-red-300">
            {savedDesigns.message}
          </p>
        ) : savedDesigns.status === 'ready' && designs.length === 0 ? (
          <p className="text-text-theme-secondary text-sm">
            No saved designs yet. Save one in the customizer.
          </p>
        ) : (
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Select
              label="Saved Design"
              value={design?.id ?? ''}
              disabled={savedDesigns.status === 'loading'}
              placeholder={
                savedDesigns.status === 'loading'
                  ? 'Loading...'
                  : 'Choose a design'
              }
              options={designs.map((option) => ({
                value: option.id,
                label: option.label,
              }))}
              onChange={(event) => {
                if (event.target.value) go({ id: event.target.value }, base);
              }}
            />
            {design &&
              versions?.status === 'ready' &&
              versions.items.length > 1 && (
                <Select
                  label="Version"
                  value={
                    design.version === undefined ? '' : String(design.version)
                  }
                  options={[
                    { value: '', label: 'Latest' },
                    ...versions.items.map((version) => ({
                      value: String(version),
                      label: `Version ${version}`,
                    })),
                  ]}
                  onChange={(event) =>
                    go(
                      event.target.value
                        ? { id: design.id, version: Number(event.target.value) }
                        : { id: design.id },
                      base,
                    )
                  }
                />
              )}
          </div>
        )}

        {design && (
          <fieldset className="min-w-0 space-y-2">
            <legend className="text-text-theme-secondary mb-1 text-sm">
              Compare With
            </legend>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5rem),1fr))] gap-1">
              {BASE_KINDS.map(({ kind, label }) => {
                const applied = base.kind === kind;
                const chooser = kind !== 'lineage';
                return (
                  <Button
                    key={kind}
                    size="sm"
                    fullWidth
                    className="min-w-0 px-1! [overflow-wrap:anywhere] whitespace-normal!"
                    variant={applied ? 'primary' : 'secondary'}
                    aria-pressed={applied}
                    aria-expanded={chooser ? editing === kind : undefined}
                    aria-controls={
                      chooser && editing === kind ? chooserId : undefined
                    }
                    onClick={() => {
                      setEditing(kind);
                      if (kind === 'lineage' && !applied) {
                        go(design, { kind: 'lineage' });
                      }
                    }}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
            {editing === 'stock' && (
              <StockSearch
                key={stockFamily}
                id={chooserId}
                initialFamily={stockFamily}
                searchStock={searchStock}
                onPick={(id, family) =>
                  go(design, { kind: 'stock', id, family })
                }
              />
            )}
            {editing === 'custom' && (
              <div id={chooserId}>
                <Select
                  aria-label="Base Design"
                  value={base.kind === 'custom' ? base.id : ''}
                  placeholder="Choose a design"
                  options={designs.map((option) => ({
                    value: option.id,
                    label:
                      option.id === design.id
                        ? `${option.label} (${
                            base.kind === 'custom' &&
                            base.id === design.id &&
                            base.version !== undefined
                              ? `version ${base.version}`
                              : 'latest'
                          })`
                        : option.label,
                  }))}
                  onChange={(event) => {
                    if (event.target.value)
                      go(design, { kind: 'custom', id: event.target.value });
                  }}
                />
              </div>
            )}
          </fieldset>
        )}
      </div>
    </details>
  );
}
