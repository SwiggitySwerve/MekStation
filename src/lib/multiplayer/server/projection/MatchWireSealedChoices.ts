import type { IGameEvent, IGameState } from '@/types/gameplay';
/** @spec openspec/specs/multiplayer-server/spec.md */
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  createSealedChoiceReveal,
  declarationActorId,
} from '@/lib/gameplay/sealedChoices';
export {
  MATCH_WIRE_SEALED_DECLARATION_TYPES,
  isMatchWireSealedDeclaration,
  sealedDeclarationsRevealedBy,
} from '@/lib/gameplay/sealedChoices';

import type { IAuthorizedViewer } from '../authorization/AuthorizedViewer';
import type { IViewerAudienceRuntimeContext } from './ViewerAudienceProjector';

import { isSpectatorPlayer } from '../lobby/spectatorSeats';
import { sideOfPlayer } from '../sideAssignments';

type AudienceState = IGameState & {
  readonly sideAssignments?: readonly {
    readonly playerId: string;
    readonly side: string;
  }[];
};

export function createMatchWireSealedChoiceAudienceContext(
  events: readonly IGameEvent[],
  state: AudienceState,
  visibleThroughSequence: number,
  seats: readonly IMatchSeat[] = [],
): Required<IViewerAudienceRuntimeContext> {
  return {
    isSealedChoiceRevealed: createSealedChoiceReveal(
      events,
      visibleThroughSequence,
    ),
    isActorOwnedByViewer(viewer: IAuthorizedViewer, event: unknown): boolean {
      // A current spectator seat owns no side (fog-of-war D6), whatever
      // its brand or a stale side assignment says. Seats, not role:
      // spectators are branded player or gm.
      if (isSpectatorPlayer(seats, viewer.principalId)) return false;
      if (viewer.role === 'gm') return true;
      const actorId = declarationActorId(event);
      if (actorId === null) return false;
      const unit = state.units[actorId];
      if (unit === undefined) return false;
      return (
        sideOfPlayer(state.sideAssignments, viewer.principalId) === unit.side
      );
    },
  };
}
