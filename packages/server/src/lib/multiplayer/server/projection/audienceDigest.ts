/**
 * Who sees a match, and a digest of what each of them sees: the same fog
 * filter and field projection the live broadcaster runs.
 */

import type { GameSide } from '@/types/gameplay';
import type {
  IGameEvent,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  minefieldEventFor,
  NO_SIDE,
} from '@/lib/battle-session/hiddenMinefields';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import {
  filterEventForPlayer,
  FogOfWarVisibilityCache,
} from '@/lib/multiplayer/server/fogOfWar';
import { projectEventForViewerClass } from '@/lib/multiplayer/server/projection/ViewerFrameProjector';
import { sidesOfPlayer } from '@/lib/multiplayer/server/sideAssignments';
import { sha256Sync } from '@/utils/events/hashUtils';

/**
 * Event ids (and mint timestamps) are dispatch-scoped; the journal
 * path derives command-scoped ids, so canonical compare excludes them.
 */
function canonicalEventMaterial(event: IGameEvent): Record<string, unknown> {
  const cloned = JSON.parse(JSON.stringify(event)) as Record<string, unknown>;
  delete cloned.id;
  delete cloned.timestamp;
  return cloned;
}

interface IAudienceSideAssignment {
  readonly playerId: string;
  readonly side: string;
}

/**
 * Audience identities come from the same durable match metadata read by
 * ServerMatchHostEvents before it calls filterEventForPlayer.
 */
export interface IMatchAudienceInput {
  readonly gmPlayerId: string;
  readonly playerIds: readonly string[];
  readonly config: { readonly fogOfWar?: boolean };
  readonly sideAssignments: readonly IAudienceSideAssignment[];
}

type MatchAudience = {
  readonly audience: string;
  readonly playerId: string;
  readonly viewerClass: 'gm' | 'player';
};

/**
 * Exported so the combat viewer probe names the SAME audiences the
 * digest does. Restating the `'gm'` / `'player:<id>'` mapping in a
 * second place is how the two would eventually disagree about who a
 * viewer id refers to.
 */
export function audiencesFor(
  input: IMatchAudienceInput,
): readonly MatchAudience[] {
  return [
    {
      audience: 'gm',
      playerId: input.gmPlayerId,
      viewerClass: 'gm',
    },
    ...input.playerIds.map((playerId) => ({
      audience: `player:${playerId}`,
      playerId,
      viewerClass: 'player' as const,
    })),
  ];
}

/**
 * Hash the exact fog-filtered, field-projected event list for one audience.
 * Every invocation has its own cache because it is a comparison snapshot,
 * never the live broadcaster's mutable cache.
 */
export function audienceDigest(
  events: readonly IGameEvent[],
  state: IGameState,
  audience: MatchAudience,
  input: IMatchAudienceInput,
): string {
  const cache = new FogOfWarVisibilityCache();
  const held = sidesOfPlayer(input.sideAssignments, audience.playerId);
  const reader = {
    ...NO_SIDE,
    ...(held.length > 0 && { audience: held as readonly GameSide[] }),
  };
  const projected: Record<string, unknown>[] = [];
  for (const event of events) {
    const fogged = filterEventForPlayer(event, audience.playerId, state, {
      config: input.config,
      cache,
    });
    if (fogged === null) continue;
    const viewerProjected = projectEventForViewerClass(
      fogged,
      audience.viewerClass,
    );
    if (viewerProjected.kind !== 'project') continue;
    const shown = viewerProjected.event as IGameEvent;
    const told =
      audience.viewerClass === 'gm' ? shown : minefieldEventFor(shown, reader);
    if (told) projected.push(canonicalEventMaterial(told));
  }
  return sha256Sync(canonicalizeJsonV1(projected));
}
