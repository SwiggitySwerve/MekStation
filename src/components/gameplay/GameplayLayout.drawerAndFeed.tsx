import React from 'react';

import type { IGameEvent } from '@/types/gameplay';
import type { IWentBackTo } from '@/types/multiplayer/Protocol';

import { EventLogDisplay } from './EventLogDisplay';
import { RecordSheetDrawer } from './GameplayLayout.sections';

export function GameplayMobileRecordSheetDrawer({
  isNarrow,
  drawerOpen,
  onToggleDrawer,
  children,
}: {
  readonly isNarrow: boolean;
  readonly drawerOpen: boolean;
  readonly onToggleDrawer: () => void;
  readonly children: React.ReactNode;
}): React.ReactElement | null {
  if (!isNarrow) return null;
  return (
    <RecordSheetDrawer open={drawerOpen} onToggle={onToggleDrawer}>
      {children}
    </RecordSheetDrawer>
  );
}

export function GameplayEventLogSlot({
  visibleEvents,
  collapsed,
  onCollapsedChange,
  actorLookup,
  floating,
  locatedUnitIds,
  onCenterUnit,
  wentBackTo,
}: {
  readonly floating: boolean;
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
      floating={floating}
      maxHeight={floating ? 240 : 150}
      actorLookup={actorLookup}
      locatedUnitIds={locatedUnitIds}
      onRowFocus={centerRow}
      wentBackTo={wentBackTo}
    />
  );
}
