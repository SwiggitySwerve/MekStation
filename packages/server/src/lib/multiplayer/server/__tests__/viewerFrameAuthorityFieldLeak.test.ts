/**
 * No player's frame, live or replayed, carries a field only the server may
 * know, such as `visibility`, the fog classifier's concealment class. The
 * authority log keeps the field, nothing else is removed, and a mid-match
 * joiner holds the same events as a connected client.
 */

import type { IGameEvent } from '@/types/gameplay';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { AUTHORITY_ONLY_EVENT_FIELDS } from '@/lib/multiplayer/server/projection/ViewerFrameProjector';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';

import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { makeViewerHost } from './viewerHost.test-helpers';

function makeSocket(): IMatchSocket & { sent: IServerMessage[] } {
  const sent: IServerMessage[] = [];
  return {
    send(data: string) {
      sent.push(JSON.parse(data) as IServerMessage);
    },
    close() {},
    readyState: 1,
    sent,
  } as IMatchSocket & { sent: IServerMessage[] };
}

/** Every event object a socket actually received, in delivery order. */
function deliveredEvents(socket: {
  readonly sent: readonly IServerMessage[];
}): Record<string, unknown>[] {
  return socket.sent
    .filter((message) => message.kind === 'Event')
    .map(
      (message) => (message as { event: Record<string, unknown> }).event ?? {},
    );
}

/** The same object without the declared server-only authority fields. */
function withoutAuthorityFields(
  event: Record<string, unknown>,
): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    if ((AUTHORITY_ONLY_EVENT_FIELDS as readonly string[]).includes(key)) {
      continue;
    }
    kept[key] = value;
  }
  // The order's id stays on the server too: only its sender gets a receipt.
  const { intentId: _order, ...payload } = event.payload as Record<
    string,
    unknown
  >;
  return { ...kept, payload };
}

/** Drives a few authoritative phase advances from the host seat. */
async function advance(
  host: ServerMatchHost,
  matchId: string,
  intentIds: readonly string[],
): Promise<void> {
  for (const intentId of intentIds) {
    await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intentId,
      intent: { kind: 'AdvancePhase' },
    } as unknown as IIntent);
  }
}

describe('viewer frame authority-only fields', () => {
  it('delivers no server-only authority field to either player under fog', async () => {
    const matchId = 'm-authority-field';
    const { host } = await makeViewerHost(matchId, true);
    const player = makeSocket();
    const opponent = makeSocket();
    host.attachSocket(player, 'pid_host');
    host.attachSocket(opponent, 'pid_opp');

    await advance(host, matchId, ['i1', 'i2', 'i3']);

    const playerEvents = deliveredEvents(player);
    const opponentEvents = deliveredEvents(opponent);

    // A projector that refused everything would deliver nothing, and
    // "no frame carries the field" would then be vacuously true.
    expect(playerEvents.length).toBeGreaterThan(0);
    expect(opponentEvents.length).toBeGreaterThan(0);

    // Under fog an event is a frame, and what happened is nested inside it.
    // A shown event's `sequence` is that audience's own count, not the
    // record's (`viewerFrameRawNegativeSweep`), so it is allowed there.
    const shown = [...playerEvents, ...opponentEvents].flatMap(
      (frame) =>
        (frame.payload as { events: Record<string, unknown>[] }).events,
    );
    expect(shown.length).toBeGreaterThan(0);
    for (const event of shown) {
      expect(Object.keys(event)).not.toContain('visibility');
      expect(Object.keys(event)).not.toContain('privateRecordRef');
    }

    for (const event of [...playerEvents, ...opponentEvents]) {
      // NAMED, not read from the production constant: with an emptied list,
      // an assertion that iterates it would pass while nothing is removed.
      expect(Object.keys(event)).not.toContain('privateRecordRef');
      expect(Object.keys(event)).not.toContain('visibility');
      expect(Object.keys(event)).not.toContain('sequence');
    }

    // CONTROL. The authority log still records the field, so the frames
    // above lost it at the wire rather than never having had it.
    const stored = await host.getEventsFromSeq(0);
    expect(
      stored.some(
        (event) => (event as { visibility?: unknown }).visibility !== undefined,
      ),
    ).toBe(true);
    expect(stored.some((event) => typeof event.sequence === 'number')).toBe(
      true,
    );
  });

  it('removes only the declared fields and leaves the rest byte-identical', async () => {
    const matchId = 'm-authority-parity';
    const { host } = await makeViewerHost(matchId, false);
    const player = makeSocket();
    host.attachSocket(player, 'pid_host');

    await advance(host, matchId, ['j1', 'j2']);

    const delivered = deliveredEvents(player);
    expect(delivered.length).toBeGreaterThan(0);

    // Fog is OFF here, so the only transformation between the authority
    // log and the wire is the projector. Anything else it touched shows
    // up as a diff.
    const stored = new Map(
      (await host.getEventsFromSeq(0)).map((event: IGameEvent) => [
        event.id,
        JSON.parse(JSON.stringify(event)) as Record<string, unknown>,
      ]),
    );
    for (const event of delivered) {
      const authoritative = stored.get(event.id as string);
      expect(authoritative).toBeDefined();
      expect(event).toEqual(withoutAuthorityFields(authoritative ?? {}));
    }
  });

  it('replays no server-only authority field to a mid-match joiner', async () => {
    const matchId = 'm-authority-replay';
    const { host } = await makeViewerHost(matchId, false);

    // The match runs on without the second player, then they join and
    // the server streams everything so far.
    const early = makeSocket();
    host.attachSocket(early, 'pid_host');
    await advance(host, matchId, ['k1', 'k2']);

    const joiner = makeSocket();
    host.attachSocket(joiner, 'pid_opp');
    await host.sendReplay(joiner, 0, 'pid_opp');

    const replayed: Record<string, unknown>[] = [];
    for (const message of joiner.sent) {
      if (message.kind !== 'ReplayChunk') continue;
      for (const event of message.events) {
        replayed.push(event as Record<string, unknown>);
      }
    }

    // A replay that delivered nothing would make the loop vacuous.
    expect(replayed.length).toBeGreaterThan(0);
    for (const event of replayed) {
      // Named again, for the same reason.
      expect(Object.keys(event)).not.toContain('privateRecordRef');
      expect(Object.keys(event)).not.toContain('visibility');
      expect(Object.keys(event)).not.toContain('sequence');
    }

    // ...and the joiner holds exactly what the live stream delivers, so
    // the two surfaces cannot describe the same match differently.
    expect(replayed).toEqual(
      (await host.getEventsFromSeq(0)).map((event: IGameEvent) =>
        withoutAuthorityFields(
          JSON.parse(JSON.stringify(event)) as Record<string, unknown>,
        ),
      ),
    );
  });
});
