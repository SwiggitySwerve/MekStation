/** One group of the price table: a line when wide, a card when narrow. */
import React from 'react';

import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { PriceTech } from '@/types/campaign/options/priceGroups';

import { IconButton } from '@/components/ui';

import { PriceGroupCell, type PriceGroupCellProps } from './PriceGroupCell';
import { changedInside, type IPriceGroupRow } from './PriceGroupRows';

interface PriceGroupRowProps {
  readonly row: IPriceGroupRow;
  /** The grid classes shared with the header. */
  readonly columns: string;
  readonly techs: readonly PriceTech[];
  readonly options: ICampaignOptions;
  readonly disabled: boolean;
  /** Absent while a search holds every shown row open. */
  readonly onToggle?: () => void;
  readonly onChange: PriceGroupCellProps['onChange'];
  readonly onEdit: (tech: PriceTech) => void;
}

/** A closed row says how many cells inside it have a value of their own. */
export function PriceGroupRow({
  row: { group, depth, hasNarrower, isOpen },
  columns,
  techs,
  options,
  disabled,
  onToggle,
  onChange,
  onEdit,
}: PriceGroupRowProps): React.ReactElement {
  const changed =
    hasNarrower && !isOpen ? changedInside(options, group.id, techs) : 0;
  return (
    <div
      role="row"
      data-testid={`price-row-${group.id}`}
      className={`border-border-theme-subtle grid grid-cols-1 gap-1 rounded border px-2 py-1 @[52rem]:gap-3 @[52rem]:rounded-none @[52rem]:border-0 @[52rem]:border-t ${columns}`}
    >
      <div
        role="rowheader"
        className="flex min-w-0 items-start gap-1"
        style={{ paddingLeft: `${depth * 0.75}rem` }}
      >
        {hasNarrower && onToggle ? (
          <IconButton
            icon={isOpen ? 'chevron-down' : 'chevron-right'}
            label={`${isOpen ? 'Close' : 'Open'} ${group.label}`}
            aria-expanded={isOpen}
            onClick={onToggle}
          />
        ) : (
          <span className="w-9 shrink-0 pointer-coarse:w-11" />
        )}
        <div className="min-w-0 py-2">
          <div className="text-text-theme-primary text-sm font-medium">
            {group.label}
          </div>
          {group.description ? (
            <div className="text-text-theme-secondary text-xs">
              {group.description}
            </div>
          ) : null}
          {changed ? (
            <div className="text-accent text-xs">{`${changed} changed inside`}</div>
          ) : null}
        </div>
      </div>
      {techs.map((tech) => (
        <PriceGroupCell
          key={tech}
          options={options}
          group={group}
          tech={tech}
          disabled={disabled}
          onChange={onChange}
          onEdit={() => onEdit(tech)}
        />
      ))}
    </div>
  );
}
