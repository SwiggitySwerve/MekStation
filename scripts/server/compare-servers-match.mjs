// Two players host, join, launch and play one match over the WebSocket of one
// server. Returns what each player saw, without ids, so servers compare.

import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

import { viewerHeadFromFrames } from '../../e2e/helpers/gmTwoPlayerViewerHead.ts';
import { REPLAY_READER_VERSION } from '../lib/replay-reader-version.mjs';
import { rulesFingerprintOf } from '../next/build-identity.mjs';

const WAIT_MS = 10_000;

export async function driveMatch({
  port,
  send,
  credentialProtocols,
  issueWireToken,
}) {
  const [host, guest, watcher] = await Promise.all([
    issueWireToken(),
    issueWireToken(),
    issueWireToken(),
  ]);
  const created = await send({
    method: 'POST',
    url: '/api/multiplayer/matches',
    headers: { authorization: `Bearer ${host.wireToken}` },
    body: {
      config: { mapRadius: 4, turnLimit: 5 },
      displayName: 'Host',
      playerIds: [host.playerId],
      layout: '1v1',
      hostSeatKind: 'human',
    },
  });
  if (created.status !== 201)
    throw new Error(`create ${created.status}: ${created.text}`);
  const { matchId, wsUrl } = created.json;
  const url = new URL(wsUrl);
  const result = {
    socketAddressIsThisServer:
      url.port === String(port) && url.pathname === '/api/multiplayer/socket',
    refused: {},
  };

  /** The status or close code of an upgrade that must not be served. */
  const refusal = (address, protocols, options) =>
    new Promise((resolve) => {
      const ws = new WebSocket(address, protocols, options);
      ws.once('open', () => {
        setTimeout(() => resolve('OPENED'), 2_000).unref();
      });
      ws.once('close', (code) => resolve(code));
      ws.once('unexpected-response', (_req, res) => {
        resolve(res.statusCode);
        ws.terminate();
      });
      ws.on('error', () => resolve('closed'));
    });
  const good = credentialProtocols(host.wireToken);
  result.refused = {
    noCredential: await refusal(wsUrl, ['mekstation.v1']),
    badCredential: await refusal(wsUrl, credentialProtocols('bm9uc2Vuc2U=')),
    tokenInUrl: await refusal(
      `${wsUrl}&token=${encodeURIComponent(host.wireToken)}`,
      good,
    ),
    otherOrigin: await refusal(wsUrl, good, { origin: 'https://evil.example' }),
    otherPath: await refusal(`ws://127.0.0.1:${port}/api/other`, good),
  };

  const open = async (player) => {
    const ws = new WebSocket(wsUrl, credentialProtocols(player.wireToken));
    const frames = [];
    const waiters = new Set();
    ws.on('message', (raw) => {
      frames.push(JSON.parse(raw.toString()));
      for (const check of waiters) check();
    });
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    const say = (message) =>
      ws.send(
        JSON.stringify({
          matchId,
          ts: new Date().toISOString(),
          playerId: player.playerId,
          ...message,
        }),
      );
    /** Waits until `test` holds for a frame after `from`. */
    const until = (what, test, from = 0) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(check);
          reject(
            new Error(
              `no ${what}; last frames: ${JSON.stringify(frames.slice(-3)).slice(0, 1500)}`,
            ),
          );
        }, WAIT_MS);
        const check = () => {
          const found = frames.slice(from).find(test);
          if (!found) return;
          clearTimeout(timer);
          waiters.delete(check);
          resolve(found);
        };
        waiters.add(check);
        check();
      });
    say({
      kind: 'SessionJoin',
      token: player.wireToken,
      lastSeq: 0,
      replayFidelityReaderMaxVersion: REPLAY_READER_VERSION,
      rulesFingerprint: rulesFingerprintOf(process.cwd()),
    });
    await until('ReplayEnd', (frame) => frame.kind === 'ReplayEnd');
    return { ws, frames, say, until };
  };

  const a = await open(host);
  const b = await open(guest);
  /** An order names itself and the last delivery its player was sent. */
  const intent = (player, value) =>
    player.say({
      kind: 'Intent',
      intent: value,
      intentId: randomUUID(),
      expectedHead: viewerHeadFromFrames(player.frames),
    });
  const seat = (id, test) => (frame) =>
    frame.kind === 'LobbyUpdated' &&
    test(frame.seats.find((entry) => entry.slotId === id));
  intent(b, { kind: 'OccupySeat', slotId: 'bravo-1' });
  await a.until(
    'guest seated',
    seat('bravo-1', (s) => s?.occupant),
  );
  intent(b, { kind: 'SetReady', slotId: 'bravo-1', ready: true });
  intent(a, { kind: 'SetReady', slotId: 'alpha-1', ready: true });
  await a.until('both ready', (frame) =>
    ['alpha-1', 'bravo-1'].every((id) => seat(id, (s) => s?.ready)(frame)),
  );
  // Only the host may launch.
  const before = b.frames.length;
  intent(b, { kind: 'LaunchMatch' });
  const refused = await b.until(
    'refusal of the guest launch',
    (frame) => frame.kind === 'Error',
    before,
  );
  result.guestLaunch = refused.code ?? refused.reason;
  const launchedFrom = a.frames.length;
  intent(a, { kind: 'LaunchMatch' });
  await b.until(
    'launch',
    (frame) => frame.kind === 'LobbyUpdated' && frame.status === 'active',
  );
  const playedFrom = a.frames.length;
  intent(a, { kind: 'AdvancePhase' });
  await a.until(
    'the played event',
    (frame) => frame.kind === 'Event',
    playedFrom,
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  const events = (player) =>
    player.frames
      .filter((frame) => frame.kind === 'Event')
      .map((frame) => `${frame.event.type}/${frame.event.phase}`);
  result.framesAfterLaunch = [
    ...new Set(a.frames.slice(launchedFrom).map((frame) => frame.kind)),
  ].sort();
  result.hostSaw = events(a);
  result.guestSaw = events(b);
  // The same match over HTTP: a spectator joins, a player reads its history.
  const ask = async (method, url, player) =>
    (
      await send({
        method,
        url,
        headers: { authorization: `Bearer ${player.wireToken}` },
        ...(method === 'POST' ? { body: {} } : {}),
      })
    ).status;
  const history = `/api/matches/${matchId}`;
  result.spectate = await ask(
    'POST',
    `/api/multiplayer/matches/${matchId}/spectate`,
    watcher,
  );
  result.history = {
    head: await ask('GET', `${history}/head`, guest),
    timeline: await ask('GET', `${history}/timeline`, guest),
    export: await ask('GET', `${history}/export?streamType=match`, guest),
    exportForStranger: await ask(
      'GET',
      `${history}/export?streamType=match`,
      watcher,
    ),
  };
  const closed = Promise.all(
    [a, b].map(({ ws }) => new Promise((resolve) => ws.once('close', resolve))),
  );
  a.ws.close();
  b.ws.close();
  await closed;
  return result;
}
