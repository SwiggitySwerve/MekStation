/**
 * The combat `IViewerProjectionProbe`: digests what one audience sees of a
 * history. It composes `audienceDigest`, which fogs and field-projects with
 * the same two steps the live broadcaster runs; a second implementation would
 * drift from what is actually sent.
 */

import type { IProjectableBranchEvent } from '@/lib/events/journal/EventHistoryCandidateVerification';
import type { IViewerProjectionProbe } from '@/lib/events/journal/EventHistoryImpactDerivation';
import type {
  IGameEvent,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  audiencesFor,
  audienceDigest,
  type IMatchAudienceInput,
} from '@/lib/multiplayer/server/projection/audienceDigest';

export interface ICombatViewerProbeDeps {
  /** Read only with fog on. */
  readonly state: IGameState;
  /** Durable audience identities: GM, players, config, side assignments. */
  readonly audience: IMatchAudienceInput;
}

/**
 * The combat probe.
 *
 * Viewer ids are the audience names `audiencesFor` mints - `'gm'` and
 * `'player:<playerId>'`.
 */
export function combatViewerProbe(
  deps: ICombatViewerProbeDeps,
): IViewerProjectionProbe {
  const byId = new Map(
    audiencesFor(deps.audience).map((audience) => [
      audience.audience,
      audience,
    ]),
  );
  return {
    digest: (viewerId: string, events: readonly IProjectableBranchEvent[]) => {
      const audience = byId.get(viewerId);
      if (audience === undefined) {
        // Neither default is safe: `player` hands the most permissive
        // projection to whoever we failed to recognise, and `gm` leaks
        // authority-only fields outright. So it refuses.
        throw new Error(
          `unknown viewer '${viewerId}': not the GM and not a seated player of this match`,
        );
      }
      return audienceDigest(
        events.map((event) => event.payload as IGameEvent),
        deps.state,
        audience,
        deps.audience,
      );
    },
  };
}
