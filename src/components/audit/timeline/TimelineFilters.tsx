/** The one row above a timeline: search, category, dates. */
import React, { useMemo, useState } from 'react';

import type { ITimelineFilters } from '@/hooks/audit';
import type { IBaseEvent } from '@/types/events';

import { Button, Checkbox, Input, SearchField, Select } from '@/components/ui';

import { eventTypeLabel } from './EventTimelineItem';

interface TimelineFiltersProps {
  readonly filters: ITimelineFilters;
  readonly onChange: (filters: ITimelineFilters) => void;
  /** Every event there is, so that only filters that apply are offered. */
  readonly events: readonly IBaseEvent[];
  /** Today in the campaign, as an ISO day; without it no dates are offered. */
  readonly campaignToday?: string;
}

const DAY_MS = 86_400_000;
const DATES = [
  { value: '', label: 'All Dates' },
  { value: '7', label: 'Last 7 Days' },
  { value: '30', label: 'Last 30 Days' },
  { value: '365', label: 'Last Year' },
  { value: 'custom', label: 'Custom Range' },
];

const daysBefore = (today: string, days: number): string =>
  new Date(Date.parse(today) - days * DAY_MS).toISOString().slice(0, 10);

function CampaignDates({
  dates,
  today,
  onChange,
}: {
  readonly dates: ITimelineFilters['campaignDates'];
  readonly today: string;
  readonly onChange: (dates: ITimelineFilters['campaignDates']) => void;
}): React.ReactElement {
  const [isCustom, setIsCustom] = useState(false);
  const recent = DATES.find(
    ({ value }) =>
      Number(value) &&
      !dates?.to &&
      dates?.from === daysBefore(today, Number(value)),
  );
  const value = isCustom || (dates && !recent) ? 'custom' : recent?.value;
  return (
    <>
      <div className="min-w-36 flex-1 sm:max-w-44">
        <Select
          aria-label="Dates"
          options={DATES}
          value={value ?? ''}
          onChange={({ target }) => {
            setIsCustom(target.value === 'custom');
            if (target.value !== 'custom')
              onChange(
                target.value
                  ? { from: daysBefore(today, Number(target.value)) }
                  : undefined,
              );
          }}
        />
      </div>
      {value === 'custom' &&
        (['from', 'to'] as const).map((end) => (
          <div key={end} className="min-w-36 flex-1 sm:max-w-44">
            <Input
              type="date"
              aria-label={end === 'from' ? 'From' : 'To'}
              value={dates?.[end] ?? ''}
              min={end === 'to' ? dates?.from : undefined}
              max={end === 'from' ? dates?.to : undefined}
              onChange={({ target }) => {
                const next = { ...dates, [end]: target.value || undefined };
                onChange(next.from || next.to ? next : undefined);
              }}
            />
          </div>
        ))}
    </>
  );
}

export function TimelineFilters({
  filters,
  onChange,
  events,
  campaignToday,
}: TimelineFiltersProps): React.ReactElement {
  const categories = useMemo(
    () => [
      { value: '', label: 'All Categories' },
      ...[...new Set(events.map(({ type }) => type))]
        .map((type) => ({ value: type, label: eventTypeLabel(type) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ],
    [events],
  );
  const { types, searchQuery, campaignDates, rootEventsOnly } = filters;
  return (
    <div
      className="mb-4 flex flex-wrap items-center gap-2"
      data-testid="timeline-filters"
    >
      <div className="basis-full sm:max-w-sm sm:flex-1 sm:basis-64">
        <SearchField
          label="Search events"
          value={searchQuery ?? ''}
          onChange={(text) =>
            onChange({ ...filters, searchQuery: text || undefined })
          }
        />
      </div>
      <div className="min-w-36 flex-1 sm:max-w-52">
        <Select
          aria-label="Category"
          options={categories}
          value={types?.[0] ?? ''}
          onChange={({ target }) =>
            onChange({
              ...filters,
              types: target.value ? [target.value] : undefined,
            })
          }
        />
      </div>
      {campaignToday && (
        <CampaignDates
          dates={campaignDates}
          today={campaignToday}
          onChange={(dates) => onChange({ ...filters, campaignDates: dates })}
        />
      )}
      {events.some((event) => event.causedBy) && (
        <Checkbox
          label="Hide Follow-Up Events"
          checked={rootEventsOnly ?? false}
          onChange={(only) =>
            onChange({ ...filters, rootEventsOnly: only || undefined })
          }
        />
      )}
      {(searchQuery || types || campaignDates || rootEventsOnly) && (
        <Button
          variant="ghost"
          onClick={() => onChange({ context: filters.context })}
        >
          Clear Filters
        </Button>
      )}
    </div>
  );
}
