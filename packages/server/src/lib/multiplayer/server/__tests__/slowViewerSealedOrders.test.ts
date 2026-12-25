/**
 * A connection that falls behind while orders are sealed.
 *
 * A sealed order is numbered for the other seat only when it is revealed,
 * so a replay in authority order carries its high delivery number before
 * lower ones. The catch-up cursor is the HIGHEST number handed to the
 * connection. That is safe because a replay is handed over whole:
 * `sendReplay` sends its frames in one synchronous loop through
 * `safeSend`, and only live frames ask `admitForSend`. This suite drives
 * real alternating turns and lets the seat reload, fall behind and drain
 * at every point of them.
 */
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { ServerMatchHost } from '../ServerMatchHost';

import { MAX_BUFFERED_BYTES } from '../ServerMatchBroadcaster';
import {
  createIntentSender,
  createSequencedHost,
  errorCodes,
  SEAT_OF,
  type IWireEvent,
} from './sequencedHost.test-helpers';
import { headOf } from './viewerHead.test-helpers';

const MATCH_ID = 'slow-viewer-sealed';
const VIEWER = 'pB';
const STEPS = 22;
const act = createIntentSender(MATCH_ID, 'slow', true);
const sideOf = (unitId: string) =>
  unitId.startsWith('unit-A') ? GameSide.Player : GameSide.Opponent;

/** Two shooters a side, so one side's first order waits sealed for a while. */
const makeHost = () =>
  createSequencedHost({
    matchId: MATCH_ID,
    createdAt: '2026-12-17T00:00:00.000Z',
    units: ['unit-A1', 'unit-A2', 'unit-B1', 'unit-B2'].map((id) => ({
      id,
      side: sideOf(id),
      position: { q: id.endsWith('1') ? 0 : 1, r: id < 'unit-B' ? 0 : 3 },
      weapons: [
        {
          id: `${id}-laser`,
          name: 'Small Laser',
          damage: 1,
          heat: 0,
          minRange: 0,
          shortRange: 14,
          mediumRange: 16,
          longRange: 18,
          ammoPerTon: -1,
          destroyed: false,
        },
      ],
      armored: true,
    })),
  });

/** The next action of the turn: every unit stands still and then fires. */
async function step(host: ServerMatchHost): Promise<void> {
  const session = host.getSessionForTests();
  const winner = pendingInitiativeWinner(session);
  const unitId = getActivePhaseUnitId(session);
  const messages =
    winner !== null
      ? await act(host, SEAT_OF[winner], {
          kind: 'AdvancePhase',
          firstMover: GameSide.Player,
        })
      : unitId === null
        ? await act(host, 'pA', { kind: 'AdvancePhase' })
        : session.currentState.phase === GamePhase.WeaponAttack
          ? await act(host, SEAT_OF[sideOf(unitId)], {
              kind: 'Attack',
              attackerId: unitId,
              targetId: unitId.replace(/[AB]/, (own) =>
                own === 'A' ? 'B' : 'A',
              ),
              weaponIds: [`${unitId}-laser`],
            })
          : await act(host, SEAT_OF[sideOf(unitId)], { kind: 'Pass', unitId });
  expect(errorCodes(messages)).toEqual([]);
}

/** A viewer's connection: its queue is over the limit after `room` frames. */
function connection() {
  const socket = {
    room: Infinity,
    frames: [] as IServerMessage[],
    readyState: 1,
    send(data: string) {
      socket.frames.push(JSON.parse(data) as IServerMessage);
      socket.room -= 1;
    },
    close() {
      socket.readyState = 3;
    },
    get bufferedAmount() {
      return socket.room > 0 ? 0 : MAX_BUFFERED_BYTES + 1;
    },
  };
  return socket;
}

/** Every event the connection was handed, with its delivery number. */
function handed(frames: readonly IServerMessage[]) {
  return frames.flatMap((frame) => {
    if (frame.kind === 'Event')
      return [
        { event: frame.event as IWireEvent, number: frame.deliverySequence! },
      ];
    if (frame.kind !== 'ReplayChunk') return [];
    return frame.events.map((event, index) => ({
      event: event as IWireEvent,
      number: frame.deliverySequences![index],
    }));
  });
}

/** The receipt a client sends: the last number with nothing missing before. */
async function acknowledge(
  host: ServerMatchHost,
  frames: readonly IServerMessage[],
): Promise<void> {
  const numbers = new Set(handed(frames).map((item) => item.number));
  let held = -1;
  while (numbers.has(held + 1)) held += 1;
  if (held >= 0)
    await host.handleDeliveryAck(VIEWER, held, headOf(frames).streamGeneration);
}

const join = (host: ServerMatchHost, socket: ReturnType<typeof connection>) =>
  host.handleSessionJoin(
    socket,
    VIEWER,
    undefined,
    MATCH_ID,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );

interface IStall {
  /** Steps before the seat reloads; the first connection was live until then. */
  readonly reload: number;
  /** Frames the new connection takes before its queue is over the limit. */
  readonly room: number;
  /** Steps the queue stays over the limit. */
  readonly stalled: number;
}

async function play({ reload, room, stalled }: IStall) {
  act.reset();
  const { host, sockets } = await makeHost();
  host.detachSocket(sockets.get(VIEWER)!);
  const first = connection();
  await join(host, first);
  for (let done = 0; done < reload; done += 1) {
    await step(host);
    await acknowledge(host, first.frames);
  }

  const socket = connection();
  socket.room = room;
  await join(host, socket);
  host.detachSocket(first);
  const replayed = handed(socket.frames).map((item) => item.number);
  let refusedAt = -1;
  for (let done = reload; done < STEPS; done += 1) {
    await step(host);
    if (socket.room <= 0 && refusedAt < 0) refusedAt = done;
    if (refusedAt >= 0 && done - refusedAt >= stalled) socket.room = Infinity;
    if (socket.room > 0) await acknowledge(host, socket.frames);
    // Hidden stays hidden: no order of the other side before its reveal.
    const events = host.getSessionForTests().events;
    const lastReveal = events.findLastIndex(
      (event) => event.type === GameEventType.AttacksRevealed,
    );
    const sealed = events
      .slice(lastReveal + 1)
      .filter(
        (event) =>
          event.type === GameEventType.AttackDeclared &&
          sideOf(
            (event.payload as { readonly attackerId: string }).attackerId,
          ) === GameSide.Player,
      )
      .map((event) => event.id);
    const seen = new Set(handed(socket.frames).map((item) => item.event.id));
    expect(sealed.filter((id) => seen.has(id))).toEqual([]);
  }
  socket.room = Infinity;
  await acknowledge(host, socket.frames);
  return { host, socket, replayed, stalledOnce: refusedAt >= 0 };
}

const byNumber = (a: number, b: number) => a - b;

describe('a connection that falls behind around a sealed reveal', () => {
  it.each(Array.from({ length: STEPS - 1 }, (_, index) => index + 1))(
    'gets every event exactly once after a reload at step %i',
    async (reload) => {
      // Room 1 and 3 end inside the replay, the others some frames later.
      for (const room of [1, 3, 8])
        for (const stalled of [3]) {
          const { host, socket } = await play({ reload, room, stalled });
          const items = handed(socket.frames);
          expect({
            room,
            stalled,
            numbers: items.map((item) => item.number).sort(byNumber),
          }).toEqual({
            room,
            stalled,
            numbers: Array.from(
              { length: host.viewerIssued(VIEWER) },
              (_, number) => number,
            ),
          });
          expect(new Set(items.map((item) => item.event.id)).size).toBe(
            items.length,
          );
        }
    },
  );

  it('covers replays whose late reveal has a high number before lower ones', async () => {
    // Without this the sweep above could pass on ordered replays alone.
    let outOfOrder = 0;
    for (let reload = 1; reload < STEPS; reload += 1) {
      const { replayed, stalledOnce } = await play({
        reload,
        room: 1,
        stalled: 1,
      });
      expect(stalledOnce).toBe(true);
      if (
        replayed.some(
          (number, index) => number > (replayed[index + 1] ?? number),
        )
      )
        outOfOrder += 1;
    }
    expect(outOfOrder).toBeGreaterThan(3);
  });
});
