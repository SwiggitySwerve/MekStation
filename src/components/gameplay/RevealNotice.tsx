/**
 * Tells a player on the map that the game master showed them a unit out of
 * their sight. It stays until it is answered, or the unit comes into sight.
 */
import React, { useState } from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { IFogContact, IFogViewState } from '@/types/gameplay/FogView';

import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { MAP_TOLD_PAINT } from '@/constants/mapOverlays';

import { deriveLabelNames } from './tabletop/labelNames';

interface INews {
  readonly unitId: string;
  readonly detail: IFogContact['detail'];
  /** What was said. The same unit in another hex is news again. */
  readonly key: string;
}

/** One entry for each unit whose place is the word of the game master. */
const newsIn = (contacts: IFogViewState['contacts']): readonly INews[] =>
  Object.entries(contacts).flatMap(([unitId, contact]) => {
    const { told, lastKnown, detail, turn } = contact;
    if (!told || !lastKnown) return [];
    const { q, r } = lastKnown.position;
    return [{ unitId, detail, key: [unitId, detail, turn, q, r].join() }];
  });

export function RevealNotice({
  contacts,
  tokens,
  locatedUnitIds,
  onShow,
}: {
  readonly contacts: IFogViewState['contacts'];
  readonly tokens: readonly IUnitToken[];
  /** The units the map can move to; none in the 3D view. */
  readonly locatedUnitIds: ReadonlySet<string>;
  /** Moves the map to the unit. */
  readonly onShow: (unitId: string) => void;
}): React.ReactElement | null {
  const news = newsIn(contacts);
  // What the battle opened with, or was told before a reload, is not news.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(
    () => new Set(news.map(({ key }) => key)),
  );
  const open = news.filter(({ key }) => !answered.has(key));
  const [first] = open;
  if (!first) return null;
  const { unitId, detail, key } = first;
  const name =
    detail === 'contact'
      ? undefined
      : deriveLabelNames(tokens).get(unitId)?.full;
  const answer = () => setAnswered((before) => new Set(before).add(key));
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
