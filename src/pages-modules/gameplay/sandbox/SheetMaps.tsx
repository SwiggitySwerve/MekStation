/**
 * What a sheet of maps lists: a picture for each map that can be played, with
 * its marks and warnings, and one line for each that cannot.
 */
import React, { useState } from 'react';

import { BattlefieldPicture } from '@/components/gameplay/BattlefieldPicture';
import { Disclosure, IconButton } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { type IMapMark } from '@/lib/sandbox/mapMarks';
import { RATINGS } from '@/lib/sandbox/mapRating';

import type { Tile } from './useSheet';

import { MapWarning, PRESSED } from './MapReport';

/** One map of the sheet. */
export function MapTile({
  tile: { seed, picture, code, warnings },
  mark,
  onRate,
  onOpen,
}: {
  readonly tile: Tile;
  readonly mark?: IMapMark['mark'];
  readonly onRate: (code: string, pressed: IMapMark['mark']) => void;
  readonly onOpen: (seed: number) => void;
}): React.ReactElement {
  const name = `Map ${seed}`;
  return (
    <li data-testid="map-tile" className="flex min-w-0 flex-col gap-1">
      {/* The button lies over the picture, which may not be inside one. */}
      <div className="relative">
        {picture && (
          // The button over it says which map this is.
          <div aria-hidden="true">
            <BattlefieldPicture picture={picture} label={name} still />
          </div>
        )}
        <button
          type="button"
          aria-label={`Open ${name}`}
          title="Open in One Map"
          data-map={seed}
          onClick={() => onOpen(seed)}
          // Any focus: a phone coming back to the map it opened has no keyboard.
          className="rounded-tag focus:ring-accent absolute inset-0 cursor-pointer scroll-my-20 hover:ring-1 hover:ring-white/60 focus:ring-2 focus:outline-none"
        >
          <span className="rounded-tag absolute top-1 right-1 flex size-6 items-center justify-center bg-black/75 text-white">
            <AppIcon name="fullscreen" className="size-4" />
          </span>
        </button>
      </div>
      <div className="flex items-center justify-between gap-1">
        <p
          className="text-text-theme-primary min-w-0 truncate text-sm tabular-nums"
          data-testid="map-tile-number"
        >
          {name}
        </p>
        <div className="flex shrink-0 gap-2">
          {RATINGS.map((rating) => (
            <IconButton
              key={rating.mark}
              icon={rating.icon}
              label={`${rating.label}, ${name}`}
              aria-pressed={mark === rating.mark}
              className={`border-edge-press border transition-none ${PRESSED[rating.mark]}`}
              onClick={() => onRate(code, rating.mark)}
            />
          ))}
        </div>
      </div>
      {warnings.map((text) => (
        <MapWarning key={text} text={text} />
      ))}
    </li>
  );
}

/** The maps that could not be made playable, folded unless all of them. */
export function FailedMaps({
  maps,
  all,
}: {
  readonly maps: readonly Tile[];
  /** The sheet is finished and holds nothing else. */
  readonly all: boolean;
}): React.ReactElement | null {
  const [open, setOpen] = useState<boolean>();
  if (maps.length === 0) return null;
  return (
    <Disclosure
      title={`${maps.length} without a playable map`}
      open={open ?? all}
      onOpenChange={setOpen}
      frame="line"
      // On a phone it starts where the pictures do.
      className="-mx-6 @2xl:mx-0"
      data-testid="failed-maps"
    >
      {/* The numbers have a column, so that a second line is indented. */}
      <ul className="text-text-theme-secondary grid grid-cols-[max-content_1fr] gap-x-2 gap-y-1 text-sm">
        {maps.map(({ seed, code, result }) => (
          <li key={code} className="col-span-2 grid grid-cols-subgrid">
            <span className="tabular-nums">{`Map ${seed}`}</span>
            <span>
              {(!result.ok && result.faults[0]?.text) ||
                'The map could not be generated.'}
            </span>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}
