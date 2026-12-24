/**
 * The campaign's options by section, with a search, filters and resets. A
 * change is saved at once. The page owns every change.
 */
import React, { useState } from 'react';
import { flushSync } from 'react-dom';

import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { Button, ConfirmDialog, EmptyState, Notice } from '@/components/ui';
import {
  allCampaignOptionSections,
  campaignOptionRefusal,
  PRICE_GROUPS_RESET_ID,
  type CampaignOptionValue,
  type ICampaignOptionSection,
  type ICampaignOptionState,
} from '@/types/campaign/options/workingOptions';

import {
  isFiltering,
  matchesFilters,
  NO_FILTERS,
  type IOptionFilters,
} from '../options/optionFilters';
import { OptionRow, optionValueText } from '../options/OptionRow';
import { OptionSection, sectionElementId } from '../options/OptionSection';
import { OptionToolbar } from '../options/OptionToolbar';
import {
  PriceGroupTable,
  type PriceGroupTableProps,
} from '../options/PriceGroupTable';
import {
  changedPriceCells,
  isRootPrice,
  PRICES_TITLE,
  priceTableView,
} from '../options/pricesSection';
import { SectionNav } from '../options/SectionNav';

export interface CampaignOptionsPanelProps {
  readonly options: ICampaignOptions;
  /** Why nothing can be changed now; the fields are then read-only. */
  readonly lockedReason?: string;
  /** `fieldId` is an option's key, or one of its parts. */
  readonly onChange: (fieldId: string, value: CampaignOptionValue) => void;
  /** Sets one group price; without it the page shows no group prices. */
  readonly onChangeCell?: PriceGroupTableProps['onChange'];
  /** Without it the page offers no reset. */
  readonly onReset?: (ids: readonly string[]) => void;
}

/** A reset the player has asked for and not yet confirmed. */
interface IResetQuestion {
  readonly title: string;
  readonly text: string;
  readonly confirm: string;
  readonly ids: readonly string[];
}

/** How many of a section's settings differ from a new campaign. */
const changedIn = (
  { title, fields }: ICampaignOptionSection,
  options: ICampaignOptions,
): number =>
  fields.filter((field) => !field.isDefault).length +
  (title === PRICES_TITLE ? changedPriceCells(options) : 0);

const settings = (count: number): string =>
  count === 1 ? '1 changed setting goes' : `${count} changed settings go`;

const idsOf = ({ title, fields }: ICampaignOptionSection): string[] => [
  ...fields.map((field) => field.id),
  ...(title === PRICES_TITLE ? [PRICE_GROUPS_RESET_ID] : []),
];

export function CampaignOptionsPanel({
  options,
  lockedReason,
  onChange,
  onChangeCell,
  onReset,
}: CampaignOptionsPanelProps): React.ReactElement {
  const [filters, setFilters] = useState<IOptionFilters>(NO_FILTERS);
  // The sections the player opened or closed since the filters last changed.
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({});
  const [question, setQuestion] = useState<IResetQuestion | null>(null);
  const locked = lockedReason !== undefined;
  const filtering = isFiltering(filters);
  const reset = locked ? undefined : onReset;

  const all = allCampaignOptionSections(options).map((section) => ({
    ...section,
    changed: changedIn(section, options),
  }));
  const shown = all
    .map((section) => {
      const prices = section.title === PRICES_TITLE;
      return {
        ...section,
        matched: section.fields.filter(
          (field) =>
            !(prices && isRootPrice(field)) && matchesFilters(field, filters),
        ),
        table:
          prices && onChangeCell
            ? priceTableView(section.fields, section.changed, filters)
            : undefined,
      };
    })
    .filter((section) => section.matched.length > 0 || section.table);
  const changed = all.reduce((sum, section) => sum + section.changed, 0);

  const filter = (next: IOptionFilters): void => {
    setFilters(next);
    setToggled({});
  };
  const setOpen = (title: string, open: boolean): void =>
    setToggled((before) => ({ ...before, [title]: open }));
  const go = (title: string): void => {
    // Opened before scrolling, so there is room to scroll it to the top.
    flushSync(() => setOpen(title, true));
    const section = document.getElementById(sectionElementId(title));
    section?.querySelector('summary')?.focus({ preventScroll: true });
    section?.scrollIntoView?.({ block: 'start' });
  };
  const askSection = (section: (typeof all)[number]): void =>
    setQuestion({
      title: `Reset ${section.title}?`,
      text: `${settings(section.changed)} back to what a new campaign has. This cannot be undone.`,
      confirm: 'Reset Section',
      ids: idsOf(section),
    });
  const askOne = (field: ICampaignOptionState): void =>
    setQuestion({
      title: `Reset ${field.meta.label}?`,
      text: `It goes back to ${optionValueText(field, field.defaultValue)}. This cannot be undone.`,
      confirm: 'Reset Option',
      ids: [field.id],
    });

  return (
    <div className="max-w-5xl space-y-4" data-testid="campaign-options-panel">
      {lockedReason ? <Notice tone="info">{lockedReason}</Notice> : null}
      <OptionToolbar filters={filters} onChange={filter} />
      {reset && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="danger"
            disabled={changed === 0}
            onClick={() =>
              setQuestion({
                title: 'Reset All Settings?',
                text: `${settings(changed)} back to what a new campaign has. This cannot be undone.`,
                confirm: 'Reset All Settings',
                ids: all.flatMap(idsOf),
              })
            }
          >
            Reset All
          </Button>
          <span className="text-text-theme-secondary text-sm">
            {changed === 0
              ? 'Every setting is as in a new campaign.'
              : `${changed} changed from default.`}
          </span>
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState
          title="No Settings Match"
          action={
            <Button onClick={() => filter(NO_FILTERS)}>
              Clear Search And Filters
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <SectionNav sections={shown} onGo={go} />
          <div className="min-w-0 space-y-2">
            {shown.map((section) => (
              <OptionSection
                key={section.title}
                title={section.title}
                changed={section.changed}
                open={toggled[section.title] ?? filtering}
                onOpenChange={(open) => setOpen(section.title, open)}
                onReset={reset && (() => askSection(section))}
              >
                {section.table && onChangeCell && (
                  <PriceGroupTable
                    {...section.table}
                    options={options}
                    lockedReason={lockedReason}
                    onChange={onChangeCell}
                  />
                )}
                {section.matched.map((field) => (
                  <OptionRow
                    key={field.id}
                    field={field}
                    locked={locked}
                    refusal={(value) =>
                      campaignOptionRefusal(options, field.id, value)
                    }
                    onChange={(value) => onChange(field.id, value)}
                    onReset={reset && (() => askOne(field))}
                  />
                ))}
              </OptionSection>
            ))}
          </div>
        </div>
      )}
      <ConfirmDialog
        isOpen={question !== null}
        title={question?.title ?? ''}
        confirmLabel={question?.confirm ?? ''}
        confirmTestId="confirm-reset-btn"
        onCancel={() => setQuestion(null)}
        onConfirm={() => {
          if (question) reset?.(question.ids);
          setQuestion(null);
        }}
      >
        {question?.text}
      </ConfirmDialog>
    </div>
  );
}
