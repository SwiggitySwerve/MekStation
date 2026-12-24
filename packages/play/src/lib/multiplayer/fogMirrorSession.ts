/**
 * The player's side of a match with hidden information. The server sends
 * changes to a view it composed for this side; they are applied and shown.
 * Nothing here folds battle events, because the device does not have them.
 * Rules: `lib/battle-session/fogView/FogView.RULES.md`.
 */
import type {
  IGameEvent,
  IGameSession,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import { applyViewChanges } from '@/lib/battle-session/fogView/viewPatch';
import {
  FOG_FRAME_TYPE,
  type IFogFramePayload,
  type IFogView,
} from '@/types/gameplay/FogView';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';

/** While the battle runs: the frames so far, in order. */
export interface IFogViewStream {
  readonly kind: 'view';
  readonly frames: readonly IGameEvent[];
}

/** Once it is over: the full record, and what was recorded after it. */
interface IFogRecordStream {
  readonly kind: 'record';
  readonly record: readonly IGameEvent[];
}

const isFrame = (event: IGameEvent): boolean =>
  (event.type as string) === FOG_FRAME_TYPE;

const frameOf = (event: IGameEvent): IFogFramePayload =>
  event.payload as unknown as IFogFramePayload;

/** The stream of a fogged battle, or null when `ordered` is a plain one. */
export function readFogStream(
  ordered: readonly IGameEvent[],
): IFogViewStream | IFogRecordStream | null {
  if (!ordered.some(isFrame)) return null;
  const end = ordered.findLastIndex(
    (event) => isFrame(event) && frameOf(event).record !== undefined,
  );
  const ending = ordered[end];
  if (!ending) return { kind: 'view', frames: ordered.filter(isFrame) };
  const record = (frameOf(ending).record ?? []) as readonly IGameEvent[];
  // What follows carries its place in this stream; the record goes on from
  // its own last number.
  const next = (record.at(-1)?.sequence ?? -1) + 1;
  return {
    kind: 'record',
    record: [
      ...record,
      ...ordered
        .slice(end + 1)
        .map((event, index) => ({ ...event, sequence: next + index })),
    ],
  };
}

/** The opening as this player knows it: the log's names and map come from it. */
function knownOpening(gameId: string, view: IFogView): IGameEvent {
  return {
    id: `${gameId}:shown:opening`,
    gameId,
    sequence: 0,
    timestamp: view.createdAt,
    type: GameEventType.GameCreated,
    turn: 0,
    phase: GamePhase.Initiative,
    payload: {
      ...view.opening,
      config: view.config,
      units: Object.values(view.roster),
    },
  };
}

/** The battle as the frames tell it, or null before the first one. */
export function fogMirrorSession({
  frames,
}: IFogViewStream): IGameSession | null {
  const [first] = frames;
  if (!first) return null;
  const view = applyViewChanges(
    {},
    frames.flatMap((frame) => frameOf(frame).changes),
  ) as IFogView;
  const shown = frames.flatMap(
    (frame) => frameOf(frame).events as readonly IGameEvent[],
  );
  return {
    id: first.gameId,
    matchId: first.gameId,
    createdAt: view.createdAt,
    updatedAt: frames.at(-1)?.timestamp ?? view.createdAt,
    config: view.config,
    units: Object.values(view.roster),
    events: [
      knownOpening(first.gameId, view),
      ...shown.map((event, index) => ({ ...event, sequence: index + 1 })),
    ],
    currentState: view.state as unknown as IGameState,
  };
}
