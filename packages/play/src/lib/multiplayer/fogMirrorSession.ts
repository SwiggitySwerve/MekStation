/**
 * The player's side of a match with hidden information. The server sends
 * changes to a view it composed for this side; they are applied and shown.
 * Nothing here folds battle events, because the device does not have them.
 * Rules: `lib/battle-session/fogView/FogView.RULES.md`.
 */
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { applyViewChanges } from '@/lib/battle-session/fogView/viewPatch';
import { viewSession } from '@/lib/battle-session/fogView/viewSession';
import {
  FOG_FRAME_TYPE,
  type IFogFramePayload,
  type IFogView,
} from '@/types/gameplay/FogView';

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
  return viewSession(first.gameId, view, shown);
}
