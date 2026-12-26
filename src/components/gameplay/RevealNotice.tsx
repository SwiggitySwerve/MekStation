/**
 * Tells a player on the map that the game master showed them a unit, in sight
 * or not. It stays until it is answered on this device, also over a reload, so
 * a reveal that came while the player was away is told when they are back.
 */
import React, { useEffect, useMemo, useState } from 'react';

import type { IGameEvent, IUnitToken } from '@/types/gameplay';
import type { IFogViewState } from '@/types/gameplay/FogView';

import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { MAP_TOLD_PAINT } from '@/constants/mapOverlays';

import { gameMasterReveals } from './gameMasterReveals';
import { deriveLabelNames } from './tabletop/labelNames';

/** One key per reveal so simultaneous answers in different tabs cannot overwrite each other. */
const storagePrefix = (reader: string): string =>
  `mekstation.reveals-answered.v2:${reader}:`;

function wasAnswered(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'yes';
  } catch {
    return false;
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
  /** The battle, side and player who reads. */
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
  const news = useMemo(() => gameMasterReveals(events), [events]);
  const prefix = storagePrefix(reader);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  useEffect(() => {
    const sync = ({ key, newValue }: StorageEvent) => {
      if (key?.startsWith(prefix) && newValue === 'yes')
        setAnswered((previous) => new Set(previous).add(key));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [prefix]);
  const open = news.filter(
    ({ key }) => !answered.has(prefix + key) && !wasAnswered(prefix + key),
  );
  const [first] = open;
  if (!first) return null;
  const { unitId, key } = first;
  const name =
    (contacts[unitId]?.detail ?? 'contact') === 'contact'
      ? undefined
      : deriveLabelNames(tokens).get(unitId)?.full;
  const answer = () => {
    const entry = prefix + key;
    setAnswered((previous) => new Set(previous).add(entry));
    try {
      localStorage.setItem(entry, 'yes');
    } catch {
      // This page can still advance without persistent storage.
    }
  };
  return (
    <div
      role="status"
      data-testid="reveal-notice"
      className="bg-surface-deep text-text-theme-primary absolute top-16 left-1/2 z-20 grid w-max max-w-[calc(100%-7rem)] -translate-x-1/2 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-lg border py-1 pr-1 pl-3 text-sm shadow sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]"
      style={{ borderColor: MAP_TOLD_PAINT.fill }}
    >
      <AppIcon
        name="eye"
        size="inline"
        style={{ color: MAP_TOLD_PAINT.fill }}
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        GM revealed <strong>{name ?? 'a unit'}</strong>.
        {open.length > 1 && ` (1 of ${open.length})`}
      </span>
      {locatedUnitIds.has(unitId) && (
        <Button
          className="col-start-2 justify-self-start sm:col-start-3"
          onClick={() => {
            onShow(unitId);
            answer();
          }}
        >
          Show on Map
        </Button>
      )}
      <IconButton
        icon="close"
        iconSize="inline"
        label="Close reveal"
        onClick={answer}
        className="col-start-3 row-span-2 row-start-1 sm:col-start-4 sm:row-span-1"
      />
    </div>
  );
}
