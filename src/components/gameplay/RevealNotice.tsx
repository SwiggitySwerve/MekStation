/**
 * Tells a player on the map that the game master showed them a unit, in sight
 * or not. It stays until it is answered on this device, also over a reload, so
 * a reveal that came while the player was away is told when they are back.
 */
import React, { useMemo, useState } from 'react';

import type { IGameEvent, IUnitToken } from '@/types/gameplay';
import type { IFogViewState } from '@/types/gameplay/FogView';

import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { MAP_TOLD_PAINT } from '@/constants/mapOverlays';

import { gameMasterReveals, type IGameMasterReveal } from './gameMasterReveals';
import { deriveLabelNames } from './tabletop/labelNames';

/** The last thing said of each unit, in the order it was said. */
const newsIn = (events: readonly IGameEvent[]): readonly IGameMasterReveal[] =>
  gameMasterReveals(events).filter(
    ({ unitId }, index, all) =>
      !all.slice(index + 1).some((later) => later.unitId === unitId),
  );

const storageKey = (reader: string): string =>
  `mekstation.reveals-answered.v1:${reader}`;

/** The reveals this reader answered on this device. */
function readAnswered(reader: string): ReadonlySet<string> {
  try {
    const keys: unknown = JSON.parse(
      localStorage.getItem(storageKey(reader)) ?? '[]',
    );
    return new Set(Array.isArray(keys) ? keys.map(String) : []);
  } catch {
    return new Set();
  }
}

function writeAnswered(reader: string, keys: ReadonlySet<string>): void {
  try {
    localStorage.setItem(storageKey(reader), JSON.stringify([...keys]));
  } catch {
    // Without storage it is only told again after a reload.
  }
}

/** Mount it anew for another `reader`. */
export function RevealNotice({
  reader,
  events,
  contacts,
  tokens,
  locatedUnitIds,
  onShow,
}: {
  /** The battle and the side that reads. */
  readonly reader: string;
  /** The log of the side. */
  readonly events: readonly IGameEvent[];
  readonly contacts: IFogViewState['contacts'];
  readonly tokens: readonly IUnitToken[];
  /** The units the map can move to; none in the 3D view. */
  readonly locatedUnitIds: ReadonlySet<string>;
  /** Moves the map to the unit. */
  readonly onShow: (unitId: string) => void;
}): React.ReactElement | null {
  const news = useMemo(() => newsIn(events), [events]);
  const [answered, setAnswered] = useState(() => readAnswered(reader));
  const open = news.filter(({ key }) => !answered.has(key));
  const [first] = open;
  if (!first) return null;
  const { unitId, key } = first;
  const name =
    (contacts[unitId]?.detail ?? 'contact') === 'contact'
      ? undefined
      : deriveLabelNames(tokens).get(unitId)?.full;
  const answer = () => {
    const now = new Set(answered).add(key);
    writeAnswered(reader, now);
    setAnswered(now);
  };
  return (
    <div
      role="status"
      data-testid="reveal-notice"
      className="bg-surface-deep/95 text-text-theme-primary absolute top-16 left-1/2 z-20 flex w-max max-w-[calc(100%-7rem)] -translate-x-1/2 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border py-1 pr-1 pl-3 text-sm shadow"
      style={{ borderColor: MAP_TOLD_PAINT.fill }}
    >
      <AppIcon name="eye" size="inline" />
      <span className="min-w-0 flex-1 basis-40">
        The game master shows you a unit{name && `: ${name}`}
        {open.length > 1 && ` (1 of ${open.length})`}
      </span>
      <span className="ml-auto flex items-center gap-1">
        {locatedUnitIds.has(unitId) && (
          <Button
            onClick={() => {
              onShow(unitId);
              answer();
            }}
          >
            Show on Map
          </Button>
        )}
        <IconButton icon="close" label="Close" onClick={answer} />
      </span>
    </div>
  );
}
