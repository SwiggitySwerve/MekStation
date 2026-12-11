/**
 * L1-SMOKE-A2M falsifiers (node:test; no build, no Jest):
 *   node --test scripts/release/l1-built-server-spectator-privacy.test.mjs
 * The matrix callbacks are falsified against scripted connections: a leaked
 * declaration id, intent id or payload, a placeholder declaration, a delivery
 * cursor gap, an exposed player-projection authority sequence, a GM control
 * that lost its declaration, an omitted or duplicated row, and a nested A1.
 * The built-server run is the production proof; nothing here is.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { test } from 'node:test';

import { A1_REQUIRED_CASES } from './l1-built-server-socket-cases.mjs';
import { COMMANDS } from './l1-built-server-spectator-context.mjs';
import {
  A2M_REQUIRED_CASES,
  ROWS,
  events,
  leaks,
  observe,
  reconnectWatcher,
  runMatrixCases,
} from './l1-built-server-spectator-privacy-cases.mjs';
import { A2M_DIRECT_CASES } from './run-l1-built-server-spectator-privacy.mjs';
import {
  AUDIENCES,
  lockedFor,
} from './run-l1-built-server-spectator-trusted-proof.mjs';

const evt = (n, type, extra = {}) => ({
  id: `e${n}`,
  type,
  payload: {},
  ...extra,
});
const live = (event, n) => ({ kind: 'Event', event, deliverySequence: n });
const chunk = (list) => ({
  kind: 'ReplayChunk',
  events: list,
  deliverySequences: list.map((_, i) => i),
});
const conn = (...messages) => ({
  frames: messages.map((parsed) => ({ raw: JSON.stringify(parsed), parsed })),
});
const secret = {
  id: 'sealed-id',
  type: 'movement_declared',
  phase: 'movement',
  turn: 1,
  needles: ['sealed-id', 'intent-9', '{"to":{"q":1,"r":2}}'],
};
const ctx = {
  check: (ok, id, message) => {
    if (!ok) throw new Error(`${id}: ${message}`);
  },
};
const clean = () =>
  conn(
    chunk([evt(0, 'game_started'), evt(1, 'phase_changed')]),
    live(evt(2, 'movement_locked', { payload: { unitId: 'u1' } }), 2),
  );
const row = (kind, audience) =>
  ROWS.find((r) => r.id === `matrix-${kind}-${audience}`);

test('the enumeration is nine withheld rows plus three GM controls, frozen, unique and in matrix order', () => {
  assert.ok(Object.isFrozen(ROWS) && Object.isFrozen(A2M_REQUIRED_CASES));
  assert.equal(new Set(A2M_REQUIRED_CASES).size, 12);
  assert.deepEqual(
    A2M_REQUIRED_CASES,
    COMMANDS.flatMap((c) => AUDIENCES.map((a) => `matrix-${c.kind}-${a.id}`)),
  );
  assert.equal(ROWS.filter((r) => !r.audience.participant).length, 9);
  assert.equal(ROWS.filter((r) => r.audience.participant).length, 3);
});

test('the direct runner composes A1 once plus the matrix, and the matrix runs no nested A1', () => {
  assert.deepEqual(A2M_DIRECT_CASES, [
    ...A1_REQUIRED_CASES,
    ...A2M_REQUIRED_CASES,
  ]);
  assert.equal(new Set(A2M_DIRECT_CASES).size, A2M_DIRECT_CASES.length);
  assert.doesNotMatch(String(runMatrixCases), /runA1Cases|A1_REQUIRED/);
});

test('a clean window with public facts, the actor lock and a contiguous cursor has no leaks', () => {
  for (const brand of ['player', 'gm'])
    assert.deepEqual(leaks(clean(), 0, secret, brand), []);
});

test('each leaked sentinel, placeholder, cursor gap and player-projection sequence is flagged', () => {
  const leaked = (extra) =>
    conn(chunk([evt(0, 'game_started')]), live(extra, 1));
  assert.deepEqual(
    leaks(leaked(evt(1, 'x', { id: 'sealed-id' })), 0, secret, 'player'),
    ['sealed sentinel'],
  );
  assert.deepEqual(
    leaks(
      leaked(evt(1, 'x', { payload: { intentId: 'intent-9' } })),
      0,
      secret,
      'player',
    ),
    ['sealed sentinel'],
  );
  assert.deepEqual(
    leaks(
      leaked(evt(1, 'x', { payload: { to: { q: 1, r: 2 } } })),
      0,
      secret,
      'player',
    ),
    ['sealed sentinel'],
  );
  const sameTurn = { phase: 'movement', turn: 1 };
  assert.deepEqual(
    leaks(leaked(evt(1, 'attack_declared', sameTurn)), 0, secret, 'gm'),
    ['declaration or placeholder event'],
  );
  assert.deepEqual(
    leaks(conn(chunk([evt(0, 'a')]), live(evt(3, 'b'), 3)), 0, secret, 'gm'),
    ['delivery cursor gap'],
  );
  assert.deepEqual(
    leaks(leaked(evt(1, 'b', { sequence: 7 })), 0, secret, 'player'),
    ['authority sequence'],
  );
  assert.deepEqual(
    leaks(leaked(evt(1, 'b', { sequence: 7 })), 0, secret, 'gm'),
    [],
  );
});

test('a leak after the reconnect cut is still found, and one before it is not mis-attributed', () => {
  const both = conn(
    live(evt(0, 'a'), 0),
    live(evt(1, 'b', { id: 'sealed-id' }), 1),
  );
  assert.deepEqual(leaks(both, 1, secret, 'player'), ['sealed sentinel']);
  assert.deepEqual(leaks(both, 2, secret, 'player'), []);
});

test('observe fails a leaking spectator and a GM control that lost the declaration', () => {
  const leaking = conn(
    chunk([evt(0, 'game_started')]),
    live(evt(1, 'x', { id: 'sealed-id' }), 1),
  );
  assert.throws(
    () => observe(ctx, row('Move', 'gm-stale'), 'live', leaking, 0, secret),
    /spectator holds withheld material/,
  );
  observe(ctx, row('Move', 'player-stale'), 'live', clean(), 0, secret);
  const gm = row('Attack', 'gm-participant');
  assert.throws(
    () => observe(ctx, gm, 'restart', clean(), 0, secret),
    /non-spectating GM lost the declaration/,
  );
  observe(
    ctx,
    gm,
    'restart',
    conn(live(evt(1, 'movement_declared', { id: 'sealed-id' }), 1)),
    0,
    secret,
  );
});

test('the barrier matches only the actor lock and events() reads live and replayed deliveries', () => {
  const lock = (unitId) => ({
    kind: 'Event',
    event: evt(1, 'attack_locked', { payload: { unitId } }),
  });
  assert.ok(lockedFor('u1')(lock('u1')));
  assert.ok(!lockedFor('u1')(lock('u2')));
  assert.ok(
    !lockedFor('u1')({
      kind: 'Event',
      event: evt(1, 'movement_declared', { payload: { unitId: 'u1' } }),
    }),
  );
  assert.deepEqual(
    events(clean()).map((e) => e.delivery),
    [0, 1, 2],
  );
  assert.deepEqual(events(conn({ kind: 'LobbyUpdated' })), []);
});

test('a declaration revealed in an earlier phase is public history, not a placeholder', () => {
  const attackRow = {
    ...secret,
    type: 'attack_declared',
    phase: 'weapon_attack',
  };
  const earlier = evt(1, 'movement_declared', { phase: 'movement', turn: 1 });
  const body = conn(chunk([evt(0, 'game_started')]), live(earlier, 1));
  assert.deepEqual(leaks(body, 0, attackRow, 'gm'), []);
  const same = evt(1, 'movement_declared', { phase: 'movement', turn: 1 });
  assert.deepEqual(
    leaks(
      conn(chunk([evt(0, 'game_started')]), live(same, 1)),
      0,
      secret,
      'gm',
    ),
    ['declaration or placeholder event'],
  );
});

test('live stale-first: the audience is prepared and established before the actor is accepted', () => {
  const source = readFileSync(
    new URL('./l1-built-server-spectator-privacy-cases.mjs', import.meta.url),
    'utf8',
  );
  const body = source.slice(source.indexOf('async function runRow'));
  const order = [
    'await prepareAudience(',
    'established(ctx, id, audience, prepared.after)',
    'await accepted(',
  ].map((needle) => body.indexOf(needle));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2]);
});

/** Scripted host and watcher sockets plus a spectate stub; the watcher's close makes the server broadcast `onClose`. */
async function reconnectStub({ status = 201, onClose }) {
  const events = [];
  const server = http.createServer((req, res) => {
    events.push(`${req.method} ${req.url}`);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ slotId: 'spectator-1' }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const host = {
    frames: [],
    async waitFor(predicate, label, { since }) {
      const index = host.frames.findIndex(
        (f, i) => i >= since && predicate(f.parsed),
      );
      if (index < 0)
        throw new Error(`premature close while waiting for ${label}`);
      return { frame: host.frames[index].parsed, index };
    },
  };
  const watcher = {
    close() {
      events.push('watcher close');
      host.frames.push({ parsed: onClose });
    },
  };
  const ctxR = {
    ...ctx,
    origin: `http://127.0.0.1:${server.address().port}`,
    limits: { waitMs: 5000 },
    redactor: { leaks: () => [] },
    evidence: { record() {} },
    reconnect: async () => (events.push('reopen'), { conn: 'reopened' }),
  };
  const state = {
    matchId: 'm1',
    identities: {
      host: { playerId: 'p-host', label: 'host', wire: 'w-host' },
      guest: { playerId: 'p-guest', label: 'guest', wire: 'w-guest' },
      watcher: { playerId: 'p-watch', label: 'watch', wire: 'w-watch' },
    },
    conns: { host, guest: {} },
  };
  return {
    events,
    run: () => reconnectWatcher(ctxR, state, watcher, 'row'),
    done: () => new Promise((ok) => server.close(ok)),
  };
}
const seats = (...ids) =>
  ids.map((playerId) => ({ kind: 'spectator', occupant: { playerId } }));

test('a spectator reconnect witnesses the seat release on its close, registers again, then reopens', async () => {
  const stub = await reconnectStub({
    onClose: { kind: 'LobbyUpdated', seats: seats('p-other') },
  });
  try {
    assert.equal(await stub.run(), 'reopened');
    assert.deepEqual(stub.events, [
      'watcher close',
      'POST /api/multiplayer/matches/m1/spectate',
      'reopen',
    ]);
  } finally {
    await stub.done();
  }
});

test('a spectator reconnect refuses a close that kept the seat', async () => {
  const stub = await reconnectStub({
    onClose: { kind: 'LobbyUpdated', seats: seats('p-watch') },
  });
  try {
    await assert.rejects(stub.run(), /spectator seat released on detach/);
    assert.deepEqual(stub.events, ['watcher close']);
  } finally {
    await stub.done();
  }
});

test('a spectator reconnect refuses a failed registration and never reopens', async () => {
  const stub = await reconnectStub({
    status: 409,
    onClose: { kind: 'LobbyUpdated', seats: [] },
  });
  try {
    await assert.rejects(
      stub.run(),
      /spectator registration after the detach failed/,
    );
    assert.ok(!stub.events.includes('reopen'));
  } finally {
    await stub.done();
  }
});
