/** Picks a range of campaign days for the Timeline. */
import React from 'react';

import { Button, Input } from '@/components/ui';

export interface ICampaignDates {
  readonly from?: string;
  readonly to?: string;
}

interface TimelineCampaignDatesProps {
  readonly dates?: ICampaignDates;
  /** Today in the campaign, as an ISO day. */
  readonly today: string;
  readonly onChange: (dates: ICampaignDates | undefined) => void;
}

const DAY_MS = 86_400_000;
const RECENT = [
  { label: 'Last 7 Days', days: 7 },
  { label: 'Last 30 Days', days: 30 },
  { label: 'Last Year', days: 365 },
] as const;

const daysBefore = (today: string, days: number): string =>
  new Date(Date.parse(today) - days * DAY_MS).toISOString().slice(0, 10);

export function TimelineCampaignDates({
  dates,
  today,
  onChange,
}: TimelineCampaignDatesProps): React.ReactElement {
  const change = (next: ICampaignDates): void =>
    onChange(next.from || next.to ? next : undefined);
  const choice = (label: string, chosen: boolean, pick: () => void) => (
    <Button
      key={label}
      size="sm"
      variant={chosen ? 'primary' : 'secondary'}
      aria-pressed={chosen}
      onClick={pick}
    >
      {label}
    </Button>
  );
  return (
    <fieldset className="space-y-3">
      <legend className="text-text-theme-secondary mb-2 text-sm font-medium">
        Campaign Dates
      </legend>
      <div className="flex flex-wrap gap-2">
        {choice('All Dates', !dates, () => onChange(undefined))}
        {RECENT.map(({ label, days }) => {
          const from = daysBefore(today, days);
          return choice(label, dates?.from === from && !dates.to, () =>
            onChange({ from }),
          );
        })}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="From"
          type="date"
          value={dates?.from ?? ''}
          max={dates?.to}
          onChange={(event) =>
            change({ ...dates, from: event.target.value || undefined })
          }
        />
        <Input
          label="To"
          type="date"
          value={dates?.to ?? ''}
          min={dates?.from}
          onChange={(event) =>
            change({ ...dates, to: event.target.value || undefined })
          }
        />
      </div>
    </fieldset>
  );
}
