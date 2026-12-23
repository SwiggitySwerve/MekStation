/**
 * @spec openspec/specs/multiplayer-server/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  createSealedChoiceReveal,
  declarationActorId,
  isSealedChoiceRevealPoint,
} from '@/lib/gameplay/sealedChoices';
import { type IGameEvent, type IGameState } from '@/types/gameplay';
import { applyEvent, deriveState } from '@/utils/gameplay/gameState';
export {
  MATCH_WIRE_SEALED_DECLARATION_TYPES,
  isMatchWireSealedDeclaration,
  sealedDeclarationsRevealedBy,
} from '@/lib/gameplay/sealedChoices';

import {
  canFogAudienceSeeUnit,
  type IFogOfWarConfig,
} from '@/lib/multiplayer/server/fogOfWar';
import { sideOfPlayer } from '@/lib/multiplayer/server/sideAssignments';

import type { IAuthorizedViewer } from '../authorization/AuthorizedViewer';
import type { IViewerAudienceRuntimeContext } from './ViewerAudienceProjector';

import { isSpectatorPlayer } from '../lobby/spectatorSeats';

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
  fog?: IFogOfWarConfig,
): Required<IViewerAudienceRuntimeContext> {
  const reveal = createSealedChoiceReveal(events, visibleThroughSequence);
  const fogged = fog?.fogOfWar === true;
  const stateAfter = revealPointStates(events, state, visibleThroughSequence);
  // Under fog a reveal reaches a viewer only if the fog rules let that
  // viewer see the declaring unit in the state right after the reveal
  // event (its version-4 lock, or the phase close). Live delivery and
  // reconnect read the same recorded state, so they agree, and a contact
  // gained or lost later neither releases nor retracts the order.
  // A fogged spectator sees public events only (fog-of-war D6), so no
  // reveal reaches it. An unknown fog policy reveals nothing early and
  // keeps the phase-close reveal public.
  const canSee = (
    viewer: IAuthorizedViewer,
    revealEvent: IGameEvent,
    unitId: string | null,
  ): boolean => {
    if (fog === undefined) return false;
    if (!fogged) return true;
    if (unitId === null) return false;
    if (isSpectatorPlayer(seats, viewer.principalId)) return false;
    const after = stateAfter(revealEvent.sequence);
    if (after === null) return false;
    return canFogAudienceSeeUnit(viewer.principalId, unitId, after, {
      config: fog,
    });
  };
  return {
    isSealedChoiceRevealed(event: unknown, viewer?: IAuthorizedViewer) {
      if (viewer === undefined) {
        // No audience: only a public reveal, which fog never makes.
        return reveal(event, undefined, fogged ? () => false : undefined);
      }
      return reveal(
        event,
        (lock) => canSee(viewer, lock, declarationActorId(lock)),
        fogged
          ? (finalization, unitId) => canSee(viewer, finalization, unitId)
          : undefined,
      );
    },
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

/**
 * The audience state right after a reveal event: the recorded history is
 * folded once, on first use, and only up to the visible sequence, keeping
 * the states after the reveal points `isSealedChoiceRevealPoint` names
 * (locks and phase closes, which `createSealedChoiceReveal` chooses
 * among). The fold supplies units; `state` keeps the viewer-assignment,
 * grid and optional-rule fields the visibility rules read. A history
 * that does not fold fails closed.
 */

function revealPointStates(
  events: readonly IGameEvent[],
  state: AudienceState,
  visibleThroughSequence: number,
): (sequence: number) => AudienceState | null {
  let folded: ReadonlyMap<number, IGameState> | null | undefined;
  return (sequence) => {
    if (folded === undefined) {
      try {
        const states = new Map<number, IGameState>();
        const first = events[0];
        let current =
          first === undefined ? null : deriveState(first.gameId, []);
        for (const event of events) {
          if (current === null || event.sequence > visibleThroughSequence) {
            break;
          }
          current = applyEvent(current, event);
          if (isSealedChoiceRevealPoint(event)) {
            states.set(event.sequence, current);
          }
        }
        folded = states;
      } catch {
        folded = null;
      }
    }
    const after = folded?.get(sequence);
    return after === undefined
      ? null
      : ({ ...state, ...after } as AudienceState);
  };
}
