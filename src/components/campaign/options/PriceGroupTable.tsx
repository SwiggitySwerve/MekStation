/**
 * The table where a player sets prices, and what may be bought, by group of
 * units or equipment and by technology. The page owns the change.
 */
import React, { useState } from 'react';

import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import {
  ALL_EQUIPMENT,
  ALL_UNITS,
  PRICE_TECHS,
  type IPriceCell,
  type PriceGroupTree,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';

import { priceExample } from './priceExample';
import { PriceGroupRow } from './PriceGroupRow';
import {
  PRICE_TECH_LABELS,
  priceGroupRows,
  type IPriceGroupRow,
} from './PriceGroupRows';

export interface PriceGroupTableProps {
  readonly options: ICampaignOptions;
  /** Why nothing can be changed now; the fields are then read-only. The page says it. */
  readonly lockedReason?: string;
  /** Only groups whose name, or a wider group's name, holds this text. */
  readonly search?: string;
  /** Show only the units' table or the equipment's. */
  readonly tree?: PriceGroupTree;
  /** Show only this technology's column. */
  readonly tech?: PriceTech;
  /** Only these groups and the rows above them. */
  readonly only?: ReadonlySet<string>;
  readonly onChange: (
    group: string,
    tech: PriceTech,
    cell: IPriceCell | undefined,
  ) => void;
}

interface ISectionProps extends Omit<
  PriceGroupTableProps,
  'search' | 'tree' | 'only'
> {
  readonly tree: PriceGroupTree;
  readonly title: string;
  readonly rows: readonly IPriceGroupRow[];
  readonly onToggle: (id: string) => void;
  /** A search or a filter chose the rows; none of them can be closed. */
  readonly filtered: boolean;
}

/** Scrolls a field reached by keyboard out from under the stuck headings. */
function reveal({ target }: React.FocusEvent): void {
  if (target.scrollIntoView && target.matches(':focus-visible'))
    target.scrollIntoView({ block: 'nearest' });
}

/** One tree: its example and column names, which stay in view, and its rows. */
function PriceSection({
  tree,
  title,
  rows,
  options,
  lockedReason,
  tech,
  filtered,
  onToggle,
  onChange,
}: ISectionProps): React.ReactElement {
  const rootId = tree === 'units' ? ALL_UNITS : ALL_EQUIPMENT;
  const [edited, setEdited] = useState<{ group: string; tech?: PriceTech }>({
    group: rootId,
  });
  const techs = tech ? [tech] : PRICE_TECHS;
  const columns = tech
    ? '@[52rem]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]'
    : '@[52rem]:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]';
  // A search can hide the row being edited; the root then gives the example.
  const shown = rows.some(({ group }) => group.id === edited.group);
  const example = priceExample(
    options,
    shown ? edited.group : rootId,
    tech ?? edited.tech,
  );
  return (
    <section
      role="table"
      aria-label={`${title} Prices`}
      className="space-y-2 @[52rem]:space-y-0 [&_button]:scroll-mt-28 [&_input]:scroll-mt-28"
      onFocus={reveal}
    >
      <div
        role="presentation"
        className="bg-surface-base sticky top-0 z-10 space-y-1 py-2"
      >
        <div role="caption" className="px-2">
          <h3 className="text-text-theme-primary text-sm font-semibold">
            {title}
          </h3>
          {example ? (
            <p
              className="text-text-theme-secondary text-xs"
              data-testid={`price-example-${tree}`}
            >
              {`Example: ${example}`}
            </p>
          ) : null}
        </div>
        <div
          role="row"
          className={`text-text-theme-secondary hidden gap-3 px-2 text-xs font-medium @[52rem]:grid ${columns}`}
        >
          <div role="columnheader">Group</div>
          {techs.map((one) => (
            <div key={one} role="columnheader">
              {PRICE_TECH_LABELS[tree][one]}
            </div>
          ))}
        </div>
      </div>
      {rows.map((one) => (
        <PriceGroupRow
          key={one.group.id}
          row={one}
          columns={columns}
          techs={techs}
          options={options}
          disabled={lockedReason !== undefined}
          onToggle={filtered ? undefined : () => onToggle(one.group.id)}
          onChange={onChange}
          onEdit={(edit) => setEdited({ group: one.group.id, tech: edit })}
        />
      ))}
    </section>
  );
}

const SECTIONS = [
  { tree: 'units', title: 'Units' },
  { tree: 'equipment', title: 'Equipment' },
] as const;

export function PriceGroupTable({
  search,
  tree,
  only,
  ...props
}: PriceGroupTableProps): React.ReactElement {
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set([ALL_UNITS, ALL_EQUIPMENT]),
  );
  const toggle = (id: string): void =>
    setOpen((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const sections = SECTIONS.filter((section) => !tree || section.tree === tree)
    .map((section) => ({
      ...section,
      rows: priceGroupRows(section.tree, open, search, only),
    }))
    .filter(({ rows }) => rows.length > 0);

  return (
    <div className="@container space-y-4" data-testid="price-group-table">
      {sections.length ? (
        <p className="text-text-theme-secondary text-sm">
          A number set on a group replaces the number of the wider group; the
          two are not multiplied. Tick Buy where a group may be bought.
        </p>
      ) : null}
      {sections.map((section) => (
        <PriceSection
          key={section.tree}
          {...props}
          {...section}
          filtered={Boolean(search?.trim()) || only !== undefined}
          onToggle={toggle}
        />
      ))}
    </div>
  );
}
