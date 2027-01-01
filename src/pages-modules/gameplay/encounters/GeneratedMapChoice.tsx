/** The generated map of an encounter: the map picker and New Map over it. */
import React, { useState } from 'react';

import { MapPicker } from '@/components/gameplay/mapPicker/MapPicker';
import { STAR_MAP_STATE_ID } from '@/components/gameplay/mapPicker/PlanetField';
import { usePlanets } from '@/components/gameplay/mapPicker/usePlanets';
import { Button, IconButton, Notice } from '@/components/ui';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { numberedMap } from '@/utils/gameplay/battlefield/siteChoice';

import type { IEncounterMap } from './useEncounterMap';

export function GeneratedMapChoice({
  map: { asked, ask, battlefield, note, saveAgain },
  disabled = false,
  battle,
}: {
  readonly map: IEncounterMap;
  readonly disabled?: boolean;
  readonly battle: React.ComponentProps<typeof MapPicker>['battle'];
}): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  const planets = usePlanets(asked?.place);
  if (!asked) return null;
  const { previous, rewind } = battlefield;
  // Another number is another place of a planet, so its facts come first.
  const waiting = !!asked.place && !planets.facts;
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <MapPicker
        value={asked}
        onChange={(chosen, typed) => ask({ ...chosen, typed })}
        battlefield={battlefield}
        planets={planets}
        battle={battle}
        open={open}
        onOpen={setOpen}
        beside={
          <>
            {saveAgain && (
              <Notice
                action={
                  <Button type="button" variant="secondary" onClick={saveAgain}>
                    Try Again
                  </Button>
                }
              >
                The map was not saved, so the battle cannot start on it.
              </Notice>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <p
                aria-live="polite"
                data-testid="map-made-anew"
                className="text-text-theme-primary min-w-40 flex-1 text-sm empty:hidden"
              >
                {note}
              </p>
              {previous && (
                <IconButton
                  icon="arrow-left"
                  label="Previous Map"
                  className="border-edge-press border"
                  onClick={() => {
                    rewind(previous);
                    ask(previous);
                  }}
                />
              )}
              <Button
                type="button"
                variant="secondary"
                className="whitespace-nowrap"
                disabled={waiting}
                aria-describedby={waiting ? STAR_MAP_STATE_ID : undefined}
                onClick={() =>
                  ask(numberedMap(asked, newMapNumber(), planets.facts))
                }
              >
                New Map
              </Button>
            </div>
          </>
        }
      />
    </fieldset>
  );
}
