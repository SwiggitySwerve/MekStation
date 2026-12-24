import React from 'react';

import type { IInspectorSupplementalData } from '@/hooks/gameplay/useUnitInspectorProjection';
import type { GameSide, IGameSession } from '@/types/gameplay';

import type { IFoggedContact } from './fogVisibility';

import { ShellSlot, useTacticalShell } from './TacticalCommandShell';
import { TacticalUnitInspector } from './TacticalUnitInspector';

export interface RecordSheetOrInspectorProps {
  readonly selectedUnitId: string | null;
  readonly session: IGameSession;
  readonly viewerPlayerId: string;
  /** Null for a watcher, who sees both sides from outside. */
  readonly viewerSide: GameSide | null;
  /** Non-null when fog hides that unit from the viewer right now. */
  readonly fogContactFor: (unitId: string) => IFoggedContact | null;
  readonly supplemental: IInspectorSupplementalData;
  /**
   * The legacy rich `RecordSheetBody` rendered as the friendly-unit
   * detail surface. Opponent units use `TacticalUnitInspector` so its
   * redaction policy remains centralized.
   */
  readonly friendlyRecordSheet: React.ReactNode;
}

interface DesktopRightTrayProps extends RecordSheetOrInspectorProps {
  readonly expanded: boolean;
  readonly planningPanel?: React.ReactNode;
  readonly onStartDragging: () => void;
}

/**
 * The unit detail surface shared by the desktop tray and the narrow drawer:
 * the full record sheet for the viewer's own units, the redacting
 * `TacticalUnitInspector` for everyone else.
 */
export function RecordSheetOrInspector({
  selectedUnitId,
  session,
  viewerPlayerId,
  viewerSide,
  fogContactFor,
  supplemental,
  friendlyRecordSheet,
}: RecordSheetOrInspectorProps): React.ReactElement {
  const { state } = useTacticalShell();
  const inspectedUnitId = state.inspectedUnit ?? selectedUnitId;
  const inspectedUnitSide = inspectedUnitId
    ? session.currentState.units[inspectedUnitId]?.side
    : null;
  const isFriendly = inspectedUnitSide === viewerSide;

  return isFriendly || inspectedUnitId === null ? (
    <>{friendlyRecordSheet}</>
  ) : (
    <TacticalUnitInspector
      inspectedUnitId={inspectedUnitId}
      session={session}
      viewerPlayerId={viewerPlayerId}
      viewerSide={viewerSide}
      opponentVisibilityScopes={state.opponentVisibilityScopes}
      supplemental={supplemental}
      fogContact={fogContactFor(inspectedUnitId)}
    />
  );
}

export function DesktopRightTray({
  expanded,
  planningPanel,
  onStartDragging,
  ...detail
}: DesktopRightTrayProps): React.ReactElement {
  const sheet = React.useRef<HTMLDivElement>(null);
  // A new activation must present its own controls, even after a player
  // scrolled to the bottom of the previous unit's damage report.
  React.useLayoutEffect(() => {
    if (sheet.current) sheet.current.scrollTop = 0;
  }, [detail.selectedUnitId, detail.session.currentState.phase, expanded]);

  return (
    <ShellSlot id="right-tray" ownerId="RecordSheetPanel">
      {expanded ? (
        <aside
          aria-label="Unit details"
          className="bg-surface-base border-border-theme absolute inset-y-0 right-0 z-10 flex w-(--tactical-tray-width) flex-col border-l shadow-2xl"
        >
          <div
            className="group absolute inset-y-0 -left-1.5 z-10 flex w-3 cursor-col-resize items-center justify-center"
            onMouseDown={onStartDragging}
            data-testid="resize-handle"
          >
            <span className="bg-border-theme-strong group-hover:bg-accent h-12 w-1 rounded-full" />
          </div>
          <div
            ref={sheet}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            data-testid="record-sheet-panel"
          >
            {planningPanel}
            <RecordSheetOrInspector {...detail} />
          </div>
        </aside>
      ) : (
        <div
          data-testid="record-sheet-panel"
          className="bg-surface-deep/90 text-text-theme-muted border-border-theme-subtle pointer-events-none absolute bottom-4 left-4 max-w-[40%] rounded-md border px-3 py-2 text-xs shadow-md"
        >
          {detail.friendlyRecordSheet}
        </div>
      )}
    </ShellSlot>
  );
}
