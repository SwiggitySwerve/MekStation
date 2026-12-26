/**
 * The campaign's options by section, with a search, filters and resets. A
 * change is saved automatically. The page owns every change.
 */
import React, {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { Button, EmptyState, Notice } from '@/components/ui';
import { newCampaignOptions, presetOf } from '@/lib/campaign/presetService';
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
import {
  optionElementId,
  OptionRow,
  optionValueText,
} from '../options/OptionRow';
import { optionRuns } from '../options/optionRuns';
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
  withShownQuality,
} from '../options/pricesSection';
import {
  ResetOptionsDialog,
  type IResetLine,
  type IResetQuestion,
} from '../options/ResetOptionsDialog';
import { SectionNav } from '../options/SectionNav';
import { WaitingNote } from '../options/WaitingNote';

export interface CampaignOptionsPanelProps {
  /** Compared with what a new campaign of its preset and type has. */
  readonly campaign: Pick<
    ICampaign,
    'options' | 'campaignType' | 'activePreset'
  >;
  /** Why nothing can be changed now; the fields are then read-only. */
  readonly lockedReason?: string;
  /** `fieldId` is an option's key, or one of its parts. */
  readonly onChange: (fieldId: string, value: CampaignOptionValue) => void;
  /** Sets one group price; without it the page shows no group prices. */
  readonly onChangeCell?: PriceGroupTableProps['onChange'];
  /** Without it the page offers no reset. */
  readonly onReset?: (ids: readonly string[]) => void;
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
  whyId,
  resettable,
  actions,
}: {
  readonly field: ICampaignOptionState;
  readonly locked: boolean;
  readonly whyId?: string;
  readonly resettable: boolean;
  readonly actions: IRowActions;
}): React.ReactElement {
  return (
    <OptionRow
      field={field}
      locked={locked}
      whyId={whyId}
      refusal={(value) => actions.refusal(field.id, value)}
      onChange={(value) => actions.change(field.id, value)}
      onReset={resettable ? () => actions.askReset(field) : undefined}
    />
  );
});

const resetLine = (field: ICampaignOptionState): IResetLine => ({
  id: field.id,
  label: field.meta.label,
  from: optionValueText(field, field.value),
  to: optionValueText(field, field.defaultValue),
});

/** How many of a section's settings differ from a new campaign. */
const changedIn = (
  { title, fields }: ICampaignOptionSection,
  options: ICampaignOptions,
): number =>
  fields.filter((field) => !field.isDefault).length +
  (title === PRICES_TITLE ? changedPriceCells(options) : 0);

/** What a reset of the section changes. */
function resetLines(
  { title, fields }: ICampaignOptionSection,
  options: ICampaignOptions,
): readonly IResetLine[] {
  const lines = fields.filter((field) => !field.isDefault).map(resetLine);
  const cells = title === PRICES_TITLE ? changedPriceCells(options) : 0;
  return cells === 0
    ? lines
    : [
        ...lines,
        {
          id: PRICE_GROUPS_RESET_ID,
          label: 'Group Prices',
          from: `${cells} set`,
          to: 'None',
        },
      ];
}

export function CampaignOptionsPanel({
  campaign,
  lockedReason,
  onChange,
  onChangeCell,
  onReset,
}: CampaignOptionsPanelProps): React.ReactElement {
  const { options, activePreset, campaignType } = campaign;
  const fresh = useMemo(
    () => newCampaignOptions({ activePreset, campaignType }),
    [activePreset, campaignType],
  );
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
      askReset: (field) =>
        setQuestion({
          title: `Reset ${field.meta.label}?`,
          lines: [resetLine(field)],
        }),
    }),
    [],
  );

  const all = useMemo(
    () =>
      allCampaignOptionSections(options, fresh).map((section) => ({
        ...section,
        fields: section.fields.map((field) =>
          withShownQuality(field, options.qualityNamesReversed),
        ),
        changed: changedIn(section, options),
      })),
    [options, fresh],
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
                ? priceTableView(section.fields, options, listed)
                : undefined,
          };
        })
        .filter((section) => section.matched.length > 0 || section.table),
    [all, options, listed, hasTable],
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
  // An option to go to that is not on the page yet: its section has to open,
  // or the filters that hide it have to be cleared, first.
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    const control =
      wanted.current &&
      document.getElementById(optionElementId(wanted.current));
    if (!control) return;
    wanted.current = null;
    control.focus({ preventScroll: true });
    control.scrollIntoView?.({ block: 'center' });
  });
  const goToOption = (id: string): void => {
    const holds = ({ fields }: ICampaignOptionSection): boolean =>
      fields.some((field) => field.id === id);
    const title = all.find(holds)?.title;
    if (!title) return;
    wanted.current = id;
    const listsIt = shown.some(({ matched }) =>
      matched.some((field) => field.id === id),
    );
    if (!listsIt) setFilters(NO_FILTERS);
    setToggled((before) => ({ ...(listsIt ? before : {}), [title]: true }));
  };
  const elsewhere = (section: ICampaignOptionSection, ids: readonly string[]) =>
    all
      .filter(({ title }) => title !== section.title)
      .flatMap(({ fields }) => fields)
      .filter(({ id }) => ids.includes(id))
      .map(({ id, meta }) => ({ id, label: meta.label }));
  const askSection = (section: (typeof all)[number]): void =>
    setQuestion({
      title: `Reset ${section.title}?`,
      lines: resetLines(section, options),
    });
  const madeNew = `a new ${presetOf(campaign).name} campaign`;
  return (
    <div className="space-y-4" data-testid="campaign-options-panel">
      {lockedReason ? <Notice tone="info">{lockedReason}</Notice> : null}
      <OptionToolbar filters={filters} onChange={filter} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-text-theme-secondary text-sm">
          {changed === 0
            ? `Every setting is as in ${madeNew}.`
            : `${changed} changed, compared with ${madeNew}.`}
        </p>
        {reset && changed > 0 && (
          <Button
            onClick={() =>
              setQuestion({
                title: 'Reset All Settings?',
                lines: all.flatMap((section) => resetLines(section, options)),
              })
            }
          >
            Reset All
          </Button>
        )}
      </div>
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
                      {/* One flat list: a row keeps its place, and the
                          focus, when its run changes. */}
                      {optionRuns(section.matched).flatMap(
                        ({ fields, waits }) => {
                          const whyId =
                            waits && `${optionElementId(fields[0].id)}-run`;
                          return [
                            waits && whyId && (
                              <WaitingNote
                                key={whyId}
                                id={whyId}
                                text={waits.text}
                                elsewhere={elsewhere(section, waits.for)}
                                onGo={goToOption}
                              />
                            ),
                            ...fields.map((field) => (
                              <PanelRow
                                key={field.id}
                                field={field}
                                locked={locked}
                                whyId={whyId}
                                resettable={reset !== undefined}
                                actions={actions}
                              />
                            )),
                          ];
                        },
                      )}
                    </>
                  )}
                </OptionSection>
              );
            })}
          </div>
        </div>
      )}
      {question && (
        <ResetOptionsDialog
          {...question}
          onCancel={() => setQuestion(null)}
          onReset={(ids) => {
            reset?.(ids);
            setQuestion(null);
          }}
        />
      )}
    </div>
  );
}
