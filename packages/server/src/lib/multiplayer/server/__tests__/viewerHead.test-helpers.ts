/**
 * Admitted viewer sockets for the viewer-head suite. Not a test file.
 *
 * Each viewer is one recording socket that went through the production
 * membership admission (`admitSocket` with a connection key) and a real
 * `handleSessionJoin`. Every server frame is kept as parsed JSON, not
 * schema-parsed, so a field the schema would strip (a raw branch id, an
 * authority range) still shows up in an assertion.
 *
 * `head()` is the viewer's own expected head as a client would compute
 * it: the `streamGeneration` of the newest `ReplayStart`, and the highest
 * delivery index issued on that generation (-1 before any numbered
 * delivery). A new generation restarts the cursor.
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { recordEvent } from '@/engine/__tests__/recordEvent';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import {
  nowIso,
  type IIntent,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';

import type { ServerMatchHost } from '../ServerMatchHost';
import type { IMatchSocket } from '../ServerMatchSocketTypes';

import { viewerHeadFromFrames } from '../../../../../../../e2e/helpers/gmTwoPlayerViewerHead';

const SOCKET_OPEN = 1;
const SOCKET_CLOSED = 3;

/** A frame exactly as it crossed the wire. */
export type IWireFrame = Readonly<Record<string, unknown>> & {
  readonly kind: string;
};

/** The live wire shape of an intent's expected head. */
export type IViewerHead = NonNullable<IIntent['expectedHead']>;

export interface IViewerSocket {
  readonly socket: IMatchSocket;
  readonly connectionKey: string;
  readonly frames: IWireFrame[];
}

export interface ISubmitResult {
  /** What `handleIntent` returned. */
  readonly returned: readonly IWireFrame[];
  /** Frames sent on the submitting socket while the intent ran. */
  readonly sent: readonly IWireFrame[];
  /** Returned and sent together, for refusals either path may carry. */
  readonly all: readonly IWireFrame[];
}

export interface IAdmittedViewer {
  readonly playerId: string;
  readonly sockets: readonly IViewerSocket[];
  readonly latest: () => IViewerSocket;
  /** Every frame on every socket this viewer has opened. */
  readonly allFrames: () => IWireFrame[];
  readonly head: () => IViewerHead;
  /** Admit a new socket and join, resuming from the viewer's head. */
  readonly join: (resume?: boolean) => Promise<IViewerSocket>;
  readonly drop: () => void;
  readonly envelope: (
    intentId: string,
    intent: IIntent['intent'],
    expectedHead?: IViewerHead,
  ) => IIntent;
  readonly submit: (envelope: IIntent) => Promise<ISubmitResult>;
}

export function recordingSocket(frames: IWireFrame[]): IMatchSocket {
  let readyState = SOCKET_OPEN;
  return {
    get readyState() {
      return readyState;
    },
    send(data: string) {
      frames.push(JSON.parse(data) as IWireFrame);
    },
    close() {
      readyState = SOCKET_CLOSED;
    },
  };
}

/** Every event `frames` hand over, each with its delivery number. */
export function numberedEvents(
  frames: readonly IServerMessage[],
): { readonly event: IGameEvent; readonly number: number }[] {
  return frames.flatMap((frame) => {
    if (frame.kind === 'Event')
      return [
        { event: frame.event as IGameEvent, number: frame.deliverySequence! },
      ];
    if (frame.kind !== 'ReplayChunk') return [];
    return frame.events.map((event, index) => ({
      event: event as IGameEvent,
      number: frame.deliverySequences![index],
    }));
  });
}

/**
 * Sends the receipt a client sends: the last of `numbers` with nothing
 * missing before it. `generation` is asked only when there is one to send.
 */
export async function sendReceipt(
  host: ServerMatchHost,
  playerId: string,
  numbers: readonly number[],
  generation: () => string | undefined,
): Promise<void> {
  const held = new Set(numbers);
  let last = -1;
  while (held.has(last + 1)) last += 1;
  if (last >= 0) await host.handleDeliveryAck(playerId, last, generation());
}

/** The head a client would hold after applying `frames` in order. */
export function headOf(frames: readonly unknown[]): IViewerHead {
  const head = viewerHeadFromFrames(frames);
  if (!head) throw new Error('The viewer has no stream generation');
  return head;
}

/**
 * The order as a client sends it: quoting the head of the frames its socket
 * was sent. A host without a journal sends no head and none is quoted.
 */
export function quotingHead(
  envelope: IIntent,
  frames: readonly unknown[],
): IIntent {
  const expectedHead = viewerHeadFromFrames(frames);
  return expectedHead ? { ...envelope, expectedHead } : envelope;
}

/**
 * The generation a seat's client was told when it first joined, read without
 * issuing that seat any delivery: a replay from past the end of the log.
 */
export async function heldGeneration(
  host: ServerMatchHost,
  playerId: string,
): Promise<string> {
  const frames: IWireFrame[] = [];
  await host.sendReplay(
    recordingSocket(frames),
    Number.MAX_SAFE_INTEGER,
    playerId,
  );
  return headOf(frames).streamGeneration;
}

/**
 * Put a hand-written event into the live battle. A journaled host replays no
 * further than the battle it has applied, so an event that is only in the
 * store would be missing from a replay whatever the audience rules say.
 */
export function recordOnHost(host: ServerMatchHost, event: IGameEvent): void {
  recordEvent(Reflect.get(host, 'session') as InteractiveSession, () => event);
}

export function replayStarts(frames: readonly IWireFrame[]): IWireFrame[] {
  return frames.filter((frame) => frame.kind === 'ReplayStart');
}

export function intentAcks(frames: readonly IWireFrame[]): IWireFrame[] {
  return frames.filter((frame) => frame.kind === 'IntentAck');
}

export function errorsOf(
  frames: readonly IWireFrame[],
  code?: string,
): IWireFrame[] {
  return frames.filter(
    (frame) =>
      frame.kind === 'Error' && (code === undefined || frame.code === code),
  );
}

export function createAdmittedViewer(
  host: ServerMatchHost,
  options: { readonly matchId: string; readonly playerId: string },
): IAdmittedViewer {
  const sockets: IViewerSocket[] = [];
  const allFrames = (): IWireFrame[] =>
    sockets.flatMap((entry) => entry.frames);
  const latest = (): IViewerSocket => {
    const entry = sockets.at(-1);
    if (!entry) throw new Error('The viewer has not joined');
    return entry;
  };
  const head = (): IViewerHead => headOf(allFrames());

  const join = async (resume = false): Promise<IViewerSocket> => {
    const prior = resume ? head() : undefined;
    const frames: IWireFrame[] = [];
    const entry: IViewerSocket = {
      socket: recordingSocket(frames),
      connectionKey: `viewer-head-${options.playerId}-${sockets.length + 1}`,
      frames,
    };
    sockets.push(entry);
    const principal = await host.admitSocket(
      entry.socket,
      options.playerId,
      entry.connectionKey,
      true,
    );
    expect(principal).not.toBeNull();
    await host.handleSessionJoin(
      entry.socket,
      options.playerId,
      undefined,
      options.matchId,
      prior?.deliveryCursor === -1 ? undefined : prior?.deliveryCursor,
      REPLAY_FIDELITY_READER_MAX_VERSION,
      prior?.streamGeneration,
    );
    expect(replayStarts(frames)).toHaveLength(1);
    const { deliveryCursor, streamGeneration } = head();
    if (deliveryCursor >= 0)
      await host.handleDeliveryAck(
        options.playerId,
        deliveryCursor,
        streamGeneration,
      );
    return entry;
  };

  const drop = (): void => {
    const entry = latest();
    host.detachSocket(entry.socket);
    entry.socket.close();
  };

  const envelope = (
    intentId: string,
    intent: IIntent['intent'],
    expectedHead?: IViewerHead,
  ): IIntent => ({
    kind: 'Intent',
    matchId: options.matchId,
    ts: nowIso(),
    playerId: options.playerId,
    intentId,
    intent,
    ...(expectedHead ? { expectedHead: { ...expectedHead } } : {}),
  });

  const submit = async (message: IIntent): Promise<ISubmitResult> => {
    const entry = latest();
    const mark = entry.frames.length;
    const returned = (await host.handleIntent(
      message,
      entry.connectionKey,
      options.playerId,
    )) as unknown as readonly IWireFrame[];
    // Round-trip the returned frames so they compare like wire frames.
    const returnedWire = JSON.parse(JSON.stringify(returned)) as IWireFrame[];
    const sent = entry.frames.slice(mark);
    return { returned: returnedWire, sent, all: [...returnedWire, ...sent] };
  };

  return {
    playerId: options.playerId,
    sockets,
    latest,
    allFrames,
    head,
    join,
    drop,
    envelope,
    submit,
  };
}
