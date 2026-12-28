import React from 'react';

import type { IInspectorSupplementalData } from '@/hooks/gameplay/useUnitInspectorProjection';
import type { GameSide, IGameSession } from '@/types/gameplay';

import type { IFoggedContact } from './fogVisibility';

import { TacticalUnitInspector } from './TacticalUnitInspector';

interface RecordSheetOrInspectorProps {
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

/** No per-opponent rules: the inspector uses its default for every opponent. */
const NO_VISIBILITY_SCOPES = {};

/**
 * The unit detail surface of the battle's unit panel:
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
  const inspectedUnitSide = selectedUnitId
    ? session.currentState.units[selectedUnitId]?.side
    : null;
  const isFriendly = inspectedUnitSide === viewerSide;

  return isFriendly || selectedUnitId === null ? (
    <>{friendlyRecordSheet}</>
  ) : (
    <TacticalUnitInspector
      inspectedUnitId={selectedUnitId}
      session={session}
      viewerPlayerId={viewerPlayerId}
      viewerSide={viewerSide}
      opponentVisibilityScopes={NO_VISIBILITY_SCOPES}
      supplemental={supplemental}
      fogContact={fogContactFor(selectedUnitId)}
    />
  );
}
