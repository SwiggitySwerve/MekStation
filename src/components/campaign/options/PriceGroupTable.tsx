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
  readonly onChange: (
    group: string,
    tech: PriceTech,
    cell: IPriceCell | undefined,
  ) => void;
}

interface ISectionProps extends Omit<PriceGroupTableProps, 'search' | 'tree'> {
  readonly tree: PriceGroupTree;
  readonly title: string;
  readonly rows: readonly IPriceGroupRow[];
  readonly onToggle: (id: string) => void;
  readonly searching: boolean;
}

/** One tree: its example, the column names and its rows. */
function PriceSection({
  tree,
  title,
  rows,
  options,
  lockedReason,
  tech,
  searching,
  onToggle,
  onChange,
}: ISectionProps): React.ReactElement {
  const rootId = tree === 'units' ? ALL_UNITS : ALL_EQUIPMENT;
  const [edited, setEdited] = useState<{ group: string; tech?: PriceTech }>({
    group: rootId,
  });
  const techs = tech ? [tech] : PRICE_TECHS;
  const columns = tech
    ? '@[44rem]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]'
    : '@[44rem]:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]';
  // A search can hide the row being edited; the root then gives the example.
  const shown = rows.some(({ group }) => group.id === edited.group);
  const example = priceExample(
    options,
    shown ? edited.group : rootId,
    tech ?? edited.tech,
  );
  return (
    <section className="space-y-2">
      <h3 className="text-text-theme-primary text-sm font-semibold">{title}</h3>
      {example ? (
        <p
          className="text-text-theme-secondary text-xs"
          data-testid={`price-example-${tree}`}
        >
          {`Example: ${example}`}
        </p>
      ) : null}
      <div
        role="table"
        aria-label={`${title} Prices`}
        className="space-y-2 @[44rem]:space-y-0"
      >
        <div
          role="row"
          className={`text-text-theme-secondary hidden gap-3 px-2 pb-1 text-xs font-medium @[44rem]:grid ${columns}`}
        >
          <div role="columnheader">Group</div>
          {techs.map((one) => (
            <div key={one} role="columnheader">
              {PRICE_TECH_LABELS[tree][one]}
            </div>
          ))}
        </div>
        {rows.map((one) => (
          <PriceGroupRow
            key={one.group.id}
            row={one}
            columns={columns}
            techs={techs}
            options={options}
            disabled={lockedReason !== undefined}
            onToggle={searching ? undefined : () => onToggle(one.group.id)}
            onChange={onChange}
            onEdit={(edit) => setEdited({ group: one.group.id, tech: edit })}
          />
        ))}
      </div>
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
      rows: priceGroupRows(section.tree, open, search),
    }))
    .filter(({ rows }) => rows.length > 0);

  return (
    <div className="@container space-y-4" data-testid="price-group-table">
      {sections.length ? (
        <p className="text-text-theme-secondary text-sm">
          A number set on a group replaces the number of the wider group; the
          two are not multiplied.
        </p>
      ) : null}
      {sections.map((section) => (
        <PriceSection
          key={section.tree}
          {...props}
          {...section}
          searching={Boolean(search?.trim())}
          onToggle={toggle}
        />
      ))}
    </div>
  );
}
