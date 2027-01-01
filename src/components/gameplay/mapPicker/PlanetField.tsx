import React, { useState } from 'react';

import type { IMapPlace } from '@/types/battlefield/MapChoice';

import { StarSystemSearch } from '@/components/campaign/StarSystemSearch';
import { Button, IconButton, Input } from '@/components/ui';
import {
  campaignStartProblem,
  EARLIEST_CAMPAIGN_START,
  LATEST_CAMPAIGN_START,
} from '@/types/campaign/campaignStart';
import { CampaignType } from '@/types/campaign/CampaignType';

import type { IPlanets } from './usePlanets';

import { LockedValue } from './LockedValue';

const LOADING = 'Loading the star map...';

/** The planet of the map and the day on it; empty, there is no planet. */
export function PlanetField({
  place,
  planets,
  lockedBy,
  onChange,
}: {
  readonly place?: IMapPlace;
  readonly planets: IPlanets;
  readonly lockedBy?: string;
  /** Without a place: No Planet. */
  readonly onChange: (place?: IMapPlace) => void;
}): React.ReactElement {
  const { state, open, retry, systems, selected } = planets;
  /** A day still being typed, or one the star map does not know. */
  const [day, setDay] = useState<{ text: string; of?: string }>();
  const shownDay = day?.of === place?.date ? day?.text : place?.date;
  const problem =
    place && shownDay !== undefined
      ? campaignStartProblem(shownDay, CampaignType.MERCENARY)
      : null;

  if (lockedBy)
    return (
      <LockedValue label="Planet" by={lockedBy}>
        {place
          ? [selected?.name, place.date].filter(Boolean).join(', ')
          : 'No Planet'}
      </LockedValue>
    );
  return (
    <div className="flex flex-wrap items-start gap-2">
      <div className="min-w-40 flex-1" onFocus={open}>
        <StarSystemSearch
          label="Planet"
          systems={systems}
          selected={selected}
          placeholder={place ? LOADING : 'No Planet'}
          noMatch={state === 'ready' ? undefined : LOADING}
          onSelect={(system) =>
            onChange({ system, date: place?.date ?? EARLIEST_CAMPAIGN_START })
          }
        />
      </div>
      {place && (
        <>
          {/* Level with the field, under its label. */}
          <div className="mt-6">
            <IconButton
              icon="close"
              label="No Planet"
              onClick={() => onChange(undefined)}
            />
          </div>
          <div className="w-36">
            <Input
              type="date"
              label="Date"
              value={shownDay}
              min={EARLIEST_CAMPAIGN_START}
              max={LATEST_CAMPAIGN_START}
              error={problem ?? undefined}
              disabled={state !== 'ready'}
              onChange={({ target: { value: text } }) => {
                setDay({ text, of: place.date });
                if (!campaignStartProblem(text, CampaignType.MERCENARY))
                  onChange({ ...place, date: text });
              }}
              onBlur={() => setDay(undefined)}
            />
          </div>
        </>
      )}
      {state === 'loading' && (
        <p role="status" className="text-text-theme-secondary w-full text-xs">
          {LOADING}
        </p>
      )}
      {state === 'failed' && (
        <div
          role="alert"
          className="flex w-full items-center justify-between gap-2"
        >
          <p className="text-sm text-red-400">
            The star map could not be loaded.
          </p>
          <Button
            type="button"
            variant="secondary"
            className="shrink-0 whitespace-nowrap"
            onClick={retry}
          >
            Try Again
          </Button>
        </div>
      )}
    </div>
  );
}
