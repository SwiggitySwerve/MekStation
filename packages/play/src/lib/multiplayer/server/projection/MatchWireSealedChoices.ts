import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  NO_SIDE,
  openingHidesMinefields,
} from '@/lib/battle-session/hiddenMinefields';
import {
  createSealedChoiceReveal,
  declarationActorId,
  isRefusedOrder,
  isSealedChoiceRevealPoint,
  isSecretOrder,
} from '@/lib/battle-session/sealedChoices';
import {
  type GameSide,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { battleSides } from '@/utils/gameplay/battleSides';
import { applyEvent, deriveState } from '@/utils/gameplay/gameState';
import { battleUnit } from '@/utils/gameplay/gameState/reinforcementState';
import { isGhostTargetChoice } from '@/utils/gameplay/ghostTargetState';
export {
  isMatchWireSealedDeclaration,
  sealedDeclarationsRevealedBy,
} from '@/lib/battle-session/sealedChoices';

import {
  canFogAudienceSeeUnit,
  type IFogOfWarConfig,
} from '@/lib/multiplayer/server/fogOfWar';
import { sidesOfPlayer } from '@/lib/multiplayer/server/sideAssignments';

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
  leadsMatch: (viewer: IAuthorizedViewer) => boolean = () => false,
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
    hidesMinefields: openingHidesMinefields(events),
    mineReader(viewer) {
      const held = isSpectatorPlayer(seats, viewer.principalId)
        ? []
        : sidesOfPlayer(state.sideAssignments, viewer.principalId);
      return {
        audience:
          held.length > 0 ? (held as readonly GameSide[]) : NO_SIDE.audience,
        sides: battleSides(state.units),
      };
    },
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
      const watching = isSpectatorPlayer(seats, viewer.principalId);
      if (viewer.role === 'gm' && !watching) return true;
      const sides: readonly string[] = watching
        ? []
        : sidesOfPlayer(state.sideAssignments, viewer.principalId);
      // An order that is not opened with the others still reaches a game master who
      // plays no side.
      if (sides.length === 0) {
        const order = event as IGameEvent;
        return (
          leadsMatch(viewer) &&
          (isSecretOrder(order) ||
            isRefusedOrder(order) ||
            isGhostTargetChoice(order))
        );
      }
      const actorId = declarationActorId(event);
      const side =
        actorId === null ? undefined : battleUnit(state, actorId)?.side;
      return side !== undefined && sides.includes(side);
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
