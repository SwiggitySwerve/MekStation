/** One group in one technology: its multiplier and whether it may be bought. */
import React, { useState } from 'react';

import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { Checkbox, IconButton, Input } from '@/components/ui';
import { groupMayBuy, groupMultiplier } from '@/lib/finances/priceSettings';
import {
  priceCellOf,
  priceCellRefusal,
} from '@/stores/campaign/priceGroupActions';
import { OPTION_META } from '@/types/campaign/CampaignOptionGroup';
import { CAMPAIGN_OPTION_SECTIONS } from '@/types/campaign/options/campaignOptionSectionList';
import {
  priceCellId,
  priceGroup,
  type IPriceCell,
  type IPriceGroup,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';
import { entryAt } from '@/utils/indexed';

import { PRICE_TECH_LABELS } from './PriceGroupRows';

export interface PriceGroupCellProps {
  readonly options: ICampaignOptions;
  readonly group: IPriceGroup;
  readonly tech: PriceTech;
  readonly disabled: boolean;
  readonly onChange: (
    group: string,
    tech: PriceTech,
    cell: IPriceCell | undefined,
  ) => void;
  /** The player is on this cell; the example follows. */
  readonly onEdit: () => void;
}

/** Where the option that forbids a whole technology is changed. */
function buyingSetBy(tech: PriceTech): string | undefined {
  if (tech === 'shared') return undefined;
  const key =
    tech === 'clan' ? 'allowClanEquipment' : 'allowInnerSpherePurchases';
  const section = CAMPAIGN_OPTION_SECTIONS.find(({ options }) =>
    options.some((one) => one.key === key),
  );
  return (
    section &&
    `Change it with ${entryAt(OPTION_META, key).label}, under ${section.title}.`
  );
}

/**
 * A group without a value of its own shows the one that counts, greyed, and
 * the group it comes from. A root's number is an option; its buying rule is
 * shown only. The number is sent when the player leaves it.
 */
export function PriceGroupCell({
  options,
  group,
  tech,
  disabled,
  onChange,
  onEdit,
}: PriceGroupCellProps): React.ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const root = group.parent === undefined;
  const own = root
    ? undefined
    : options.priceGroups?.[priceCellId(group.id, tech)];
  const times = groupMultiplier(options, group.id, tech);
  const buying = groupMayBuy(options, group.id, tech);
  const inherited = !root && own?.multiplier === undefined;
  const column = PRICE_TECH_LABELS[group.tree][tech];
  const name = `${group.label}, ${column}`;
  const fromGroup = (id: string): string => `From ${priceGroup(id)!.label}`;

  /** Sends the cell with this field replaced, or nothing when none is left. */
  const send = (change: IPriceCell): void =>
    onChange(group.id, tech, priceCellOf({ ...own, ...change }));

  /** An emptied number removes the group's own; a root keeps its number. */
  const commit = (): void => {
    if (draft === null) return;
    if (draft.trim() === '') {
      setDraft(null);
      setError(undefined);
      if (!inherited && !root) send({ multiplier: undefined });
      return;
    }
    const multiplier = Number(draft);
    const refused = priceCellRefusal(group.id, tech, { multiplier });
    setError(refused);
    if (refused) return;
    setDraft(null);
    if (inherited || multiplier !== times.value) send({ multiplier });
  };

  return (
    <div role="cell" className="min-w-0 space-y-1" onFocus={onEdit}>
      <div className="text-text-theme-secondary text-xs font-medium @[44rem]:hidden">
        {column}
      </div>
      <div className="flex items-start gap-1">
        <div className="w-24">
          <Input
            type="number"
            inputMode="decimal"
            variant="compact"
            min={0}
            step={0.1}
            aria-label={`Price multiplier: ${name}`}
            className={inherited ? '!text-text-theme-secondary italic' : ''}
            value={draft ?? String(times.value)}
            disabled={disabled}
            error={error}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commit();
            }}
          />
        </div>
        {own && !disabled ? (
          <IconButton
            icon="undo"
            label={`Reset ${name}`}
            onClick={() => {
              setDraft(null);
              setError(undefined);
              onChange(group.id, tech, undefined);
            }}
          />
        ) : null}
      </div>
      {inherited ? (
        <p className="text-text-theme-secondary text-xs">
          {fromGroup(times.from)}
        </p>
      ) : null}
      <Checkbox
        aria-label={`May Be Bought: ${name}`}
        label={
          <span
            className={
              own?.mayBuy === undefined ? 'text-text-theme-secondary' : ''
            }
          >
            May Be Bought
          </span>
        }
        checked={buying.value}
        disabled={disabled || root}
        onChange={(mayBuy) => send({ mayBuy })}
      />
      {root ? (
        <p className="text-text-theme-secondary text-xs">{buyingSetBy(tech)}</p>
      ) : own?.mayBuy === undefined &&
        (!buying.value || priceGroup(buying.from)?.parent) ? (
        <p className="text-text-theme-secondary text-xs">
          {`Buying: from ${priceGroup(buying.from)!.label}`}
        </p>
      ) : null}
    </div>
  );
}
