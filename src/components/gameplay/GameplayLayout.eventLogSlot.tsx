import React from 'react';

import type { IGameEvent } from '@/types/gameplay';
import type { IWentBackTo } from '@/types/multiplayer/Protocol';

import { EventLogDisplay } from './EventLogDisplay';

export function GameplayEventLogSlot({
  visibleEvents,
  collapsed,
  onCollapsedChange,
  actorLookup,
  locatedUnitIds,
  onCenterUnit,
  wentBackTo,
}: {
  readonly visibleEvents: readonly IGameEvent[];
  readonly collapsed: boolean;
  readonly onCollapsedChange?: (collapsed: boolean) => void;
  readonly actorLookup: Record<string, string>;
  readonly locatedUnitIds: ReadonlySet<string>;
  readonly onCenterUnit: (unitId: string) => void;
  readonly wentBackTo?: IWentBackTo | null;
}): React.ReactElement {
  const centerRow = React.useCallback(
    (_eventId: string, unitId?: string) => {
      if (unitId) onCenterUnit(unitId);
    },
    [onCenterUnit],
  );
  return (
    <EventLogDisplay
      events={visibleEvents}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      floating
      maxHeight={240}
      actorLookup={actorLookup}
      locatedUnitIds={locatedUnitIds}
      onRowFocus={centerRow}
      wentBackTo={wentBackTo}
    />
  );
}
