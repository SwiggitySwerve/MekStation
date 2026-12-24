/**
 * The campaign's options by section, with a search, filters and resets. A
 * change is saved at once. The page owns every change.
 */
import React, {
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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

const PriceTable = React.memo(PriceGroupTable);

/** What a row asks of the page; one object, so that rows can be kept. */
interface IRowActions {
  readonly refusal: (
    id: string,
    value: CampaignOptionValue,
  ) => string | undefined;
  readonly change: (id: string, value: CampaignOptionValue) => void;
  readonly askReset: (field: ICampaignOptionState) => void;
}

/** A row that renders again only when its field or the page's lock changes. */
const PanelRow = React.memo(function PanelRow({
  field,
  locked,
  resettable,
  actions,
}: {
  readonly field: ICampaignOptionState;
  readonly locked: boolean;
  readonly resettable: boolean;
  readonly actions: IRowActions;
}): React.ReactElement {
  return (
    <OptionRow
      field={field}
      locked={locked}
      refusal={(value) => actions.refusal(field.id, value)}
      onChange={(value) => actions.change(field.id, value)}
      onReset={resettable ? () => actions.askReset(field) : undefined}
    />
  );
});

const oneQuestion = (field: ICampaignOptionState): IResetQuestion => ({
  title: `Reset ${field.meta.label}?`,
  text: `It goes back to ${optionValueText(field, field.defaultValue)}. This cannot be undone.`,
  confirm: 'Reset Option',
  ids: [field.id],
});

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
  // The list follows the filters after the field has shown what was typed.
  const listed = useDeferredValue(filters);
  const filtering = isFiltering(listed);
  const reset = locked ? undefined : onReset;
  const hasTable = onChangeCell !== undefined;

  const latest = useRef({ options, onChange });
  useLayoutEffect(() => {
    latest.current = { options, onChange };
  });
  const actions = useMemo<IRowActions>(
    () => ({
      refusal: (id, value) =>
        campaignOptionRefusal(latest.current.options, id, value),
      change: (id, value) => latest.current.onChange(id, value),
      askReset: (field) => setQuestion(oneQuestion(field)),
    }),
    [],
  );

  const all = useMemo(
    () =>
      allCampaignOptionSections(options).map((section) => ({
        ...section,
        changed: changedIn(section, options),
      })),
    [options],
  );
  const shown = useMemo(
    () =>
      all
        .map((section) => {
          const prices = section.title === PRICES_TITLE;
          return {
            ...section,
            matched: section.fields.filter(
              (field) =>
                !(prices && isRootPrice(field)) &&
                matchesFilters(field, listed),
            ),
            table:
              prices && hasTable
                ? priceTableView(section.fields, section.changed, listed)
                : undefined,
          };
        })
        .filter((section) => section.matched.length > 0 || section.table),
    [all, listed, hasTable],
  );
  const changed = all.reduce((sum, section) => sum + section.changed, 0);

  const filter = (next: IOptionFilters): void => {
    setFilters(next);
    setToggled((before) => (Object.keys(before).length ? {} : before));
  };
  // A section that opens or closes because of the filters is not recorded.
  const setOpen = (title: string, open: boolean): void =>
    setToggled((before) =>
      (before[title] ?? filtering) === open
        ? before
        : { ...before, [title]: open },
    );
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
            {shown.map((section) => {
              const open = toggled[section.title] ?? filtering;
              return (
                <OptionSection
                  key={section.title}
                  title={section.title}
                  changed={section.changed}
                  open={open}
                  onOpenChange={(next) => setOpen(section.title, next)}
                  onReset={reset && (() => askSection(section))}
                >
                  {/* A section never opened has nothing mounted. */}
                  {(open || section.title in toggled) && (
                    <>
                      {section.table && onChangeCell && (
                        <PriceTable
                          {...section.table}
                          options={options}
                          lockedReason={lockedReason}
                          onChange={onChangeCell}
                        />
                      )}
                      {section.matched.map((field) => (
                        <PanelRow
                          key={field.id}
                          field={field}
                          locked={locked}
                          resettable={reset !== undefined}
                          actions={actions}
                        />
                      ))}
                    </>
                  )}
                </OptionSection>
              );
            })}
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
