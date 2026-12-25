/**
 * Presentational strip for a viewer-projected lineage block.
 *
 * Reason is rendered only when the key is present so a player
 * projection (key omitted) cannot grow a blank "reason" row. Not
 * mounted on /audit/timeline — that page lists IBaseEvent[] from
 * EventStoreService and is not this HTTP surface.
 */

import React from 'react';

import { LogRow } from '@/components/ui/Log';
import {
  isGmLineageTransition,
  type IViewerHistoryLineage,
} from '@/lib/multiplayer/server/history/ViewerHistoryLineage';

export interface MatchHistoryLineageProps {
  readonly lineage: IViewerHistoryLineage;
}

export function MatchHistoryLineage({
  lineage,
}: MatchHistoryLineageProps): React.ReactElement {
  return (
    <ol data-testid="match-history-lineage">
      {lineage.transitions.map((transition) => (
        <li
          key={`${transition.fromBranchId}:${transition.toBranchId}:${transition.supersededAt}`}
          data-testid="match-history-lineage-transition"
        >
          <LogRow
            icon="undo"
            iconClassName="text-amber-400"
            text={`${transition.fromBranchId} → ${transition.toBranchId}`}
            detail={
              isGmLineageTransition(transition) && (
                <span
                  className="text-text-theme-secondary"
                  data-testid="match-history-lineage-reason"
                >
                  {transition.reason}
                </span>
              )
            }
            result={`${isGmLineageTransition(transition) ? `cutoff ${transition.baseRevision} · ` : ''}${transition.invalidatedArtifacts.length} artifacts`}
          />
        </li>
      ))}
    </ol>
  );
}
