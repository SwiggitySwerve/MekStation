/** @spec openspec/specs/tactical-map-interface/spec.md */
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
  readonly viewerSide: GameSide;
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
  readonly mapPanelWidth: number;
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
  mapPanelWidth,
  ...detail
}: DesktopRightTrayProps): React.ReactElement {
  return (
    <ShellSlot id="right-tray" ownerId="RecordSheetPanel">
      <div
        // INSTRUMENT rail. `min-h-0 overflow-y-auto` keeps the full
        // armor/structure/heat table reachable by scrolling within the
        // rail once the FOCUS row is height-bounded (tactical-map-flex-basis)
        // — every location stays glanceable instead of clipping below the
        // map band's bottom edge.
        className="min-h-0 flex-1 overflow-y-auto"
        style={{ width: `${100 - mapPanelWidth}%` }}
        data-testid="record-sheet-panel"
      >
        <RecordSheetOrInspector {...detail} />
      </div>
    </ShellSlot>
  );
}
