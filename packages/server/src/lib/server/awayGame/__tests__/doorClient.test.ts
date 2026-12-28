/**
 * The friend's side of the home door, against a small server on 127.0.0.1. The
 * client is told it dials a home address; the injected `request` is what takes
 * the connection to loopback.
 *
 * @jest-environment node
 */
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createServer, request } from 'node:http';

import { createHomeDoor } from '../../homeDoor';
import {
  createDoorClient,
  type DoorRequest,
  type IDoorClientOptions,
} from '../doorClient';

const HOST = '192.168.1.20';
const SESSION = 'mekstation_door_session_match-1=abc_DEF-123';

interface ISeen {
  method?: string;
  url?: string;
  headers: IncomingMessage['headers'];
  hosts: string[];
  body: string;
}

const toLoopback: DoorRequest = (options, onResponse) =>
  request({ ...options, host: '127.0.0.1' }, onResponse);

let server: Server;
let port: number;
let seen: ISeen[];
let answer: (req: IncomingMessage, res: ServerResponse) => void;

beforeEach(async () => {
  seen = [];
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      seen.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        hosts: req.rawHeaders.filter(
          (_, i) => i % 2 === 1 && /^host$/i.test(req.rawHeaders[i - 1]),
        ),
        body,
      });
      answer(req, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const client = (more: Partial<IDoorClientOptions> = {}) =>
  createDoorClient({ host: HOST, port, request: toLoopback, ...more });

const reply =
  (status: number, body = '', headers: Record<string, string> = {}) =>
  (_req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(status, headers);
    res.end(body);
  };

const json = (body: unknown) => reply(200, JSON.stringify(body));

const joined = reply(303, '', {
  Location: '/multiplayer/lobby/ABC234',
  'Set-Cookie': `${SESSION}; Path=/; HttpOnly`,
});

const IDENTITY = {
  token: 'wire-token',
  expiresAt: '2026-12-24T12:00:00.000Z',
  playerId: 'pid_1',
  displayName: 'Robin',
  publicKey: 'key',
  matchId: 'match-1',
};

const GAME = {
  kind: 'battle',
  matchId: 'match-1',
  roomCode: 'ABC234',
  campaignId: null,
  build: {
    appVersion: '1.4.0',
    rulesFingerprint: null,
    catalogFingerprint: 'c',
  },
  recordKey: 'key',
  battles: ['match-1'],
};

const COPY = {
  kind: 'copy',
  header: {
    formatVersion: 1,
    matchId: 'match-1',
    startedAt: '2026-12-24T10:00:00.000Z',
    appVersion: '1.4.0',
    rulesFingerprint: null,
    catalogFingerprint: null,
    gmPlayerId: 'pid_host',
    players: [{ playerId: 'pid_host', side: 'player', later: 1 }],
    addedByANewerBuild: true,
  },
  headerDigest: 'h',
  entries: [
    {
      sequence: 0,
      event: { type: 'game_created', payload: { nested: [1] } },
      digest: 'd',
      stateDigest: null,
      signer: null,
      signature: null,
    },
  ],
  more: false,
  lastSequence: 0,
  finished: false,
};

describe('createDoorClient', () => {
  it.each(['127.0.0.1', '8.8.8.8', 'localhost'])('will not dial %s', (host) => {
    expect(() => createDoorClient({ host, port: 3816 })).toThrow();
  });

  it('will not dial a port below 1024', () => {
    expect(() => createDoorClient({ host: HOST, port: 22 })).toThrow();
  });
});

describe('door client join', () => {
  it('posts the form with one Host header and keeps the session', async () => {
    answer = joined;
    const door = client();
    await expect(
      door.join({ code: 'ABCD EFGH', name: 'Robin & Sam' }),
    ).resolves.toEqual({ kind: 'joined', session: SESSION });
    expect(seen[0]).toMatchObject({
      method: 'POST',
      url: '/door',
      hosts: [`${HOST}:${port}`],
    });
    expect(seen[0].headers['content-type']).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(Object.fromEntries(new URLSearchParams(seen[0].body))).toEqual({
      code: 'ABCD EFGH',
      name: 'Robin & Sam',
    });
    answer = json(IDENTITY);
    await expect(door.identity()).resolves.toEqual({
      kind: 'answer',
      value: IDENTITY,
    });
    expect(seen[1]).toMatchObject({
      method: 'POST',
      url: '/api/door/identity',
    });
    expect(seen[1].headers.cookie).toBe(SESSION);
  });

  it('returns with the session it was given', async () => {
    answer = joined;
    await client({ sessions: [SESSION] }).join({ code: 'A', name: 'Robin' });
    expect(seen[0].headers.cookie).toBe(SESSION);
  });

  it.each([
    'mekstation_door_session_m=a; b=c',
    'mekstation_door_session_m=a\r\nX: y',
    'another_cookie=abc',
  ])('never sends %j as a session', async (session) => {
    answer = joined;
    await client({ sessions: [session] }).join({ code: 'A', name: 'Robin' });
    expect(seen[0].headers.cookie).toBeUndefined();
  });

  it.each([
    [401, 'wrong-code'],
    [429, 'blocked'],
    [400, 'bad-name'],
    [403, 'not-a-door'],
    [200, 'not-a-door'],
    [303, 'not-a-door'],
  ])('reads status %i without a session as %s', async (status, reason) => {
    answer = reply(status, '<!doctype html>');
    const result = await client().join({ code: 'A', name: 'Robin' });
    expect(result).toMatchObject({ kind: 'refused', reason });
    expect(result).toHaveProperty('message', expect.stringMatching(/\.$/));
  });

  it('says unreachable when nothing listens', async () => {
    const door = client();
    await new Promise((resolve) => server.close(resolve));
    await expect(
      door.join({ code: 'A', name: 'Robin' }),
    ).resolves.toMatchObject({ reason: 'unreachable' });
  });

  it('is what the real door takes', async () => {
    const real = createHomeDoor({
      port: 0,
      listAddresses: () => [
        { name: 'lo-test', address: '127.0.0.1', netmask: '255.0.0.0' },
      ],
      handleRequest: async () => undefined,
      acceptSocket: () => undefined,
    });
    await real.open({
      address: '127.0.0.1',
      matchId: 'match-1',
      roomCode: 'ABC234',
    });
    try {
      const status = real.status();
      if (!status.open) throw new Error('not open');
      const through: Partial<IDoorClientOptions> = {
        port: status.port,
        // The real door is bound to loopback, so it expects that Host.
        request: (options, onResponse) =>
          toLoopback(
            {
              ...options,
              headers: {
                ...options.headers,
                Host: `127.0.0.1:${status.port}`,
              },
            },
            onResponse,
          ),
      };
      const enter = async (session?: string) => {
        const door = client({ ...through, sessions: session ? [session] : [] });
        const entry = await door.join({ code: status.code, name: 'Robin' });
        if (entry.kind !== 'joined') throw new Error(entry.message);
        const identity = await door.identity();
        if (identity.kind !== 'answer') throw new Error(identity.message);
        return { session: entry.session, identity: identity.value };
      };
      const first = await enter();
      expect(first.identity).toMatchObject({
        displayName: 'Robin',
        matchId: 'match-1',
      });
      const back = await enter(first.session);
      expect(back.identity.playerId).toBe(first.identity.playerId);
    } finally {
      await real.close();
    }
  });
});

describe('door client answers', () => {
  it('reads the game', async () => {
    answer = json(GAME);
    await expect(client({ sessions: [SESSION] }).game()).resolves.toEqual({
      kind: 'answer',
      value: GAME,
    });
    expect(seen[0]).toMatchObject({ method: 'GET', url: '/api/door/game' });
  });

  it.each([
    ['of today', { ...COPY, lastDigest: 'd' }],
    ['of an older host, without the last digest', COPY],
  ])('keeps every signed field of a record page %s', async (_, value) => {
    answer = json(value);
    await expect(client().record('match-1', 3)).resolves.toEqual({
      kind: 'answer',
      value,
    });
    expect(seen[0].url).toBe('/api/door/record/match-1/3');
  });

  it('takes a record of a battle between more than two sides', async () => {
    const value = {
      ...COPY,
      header: {
        ...COPY.header,
        players: [{ playerId: 'pid_host', side: 'side-3' }],
      },
    };
    answer = json(value);
    await expect(client().record('match-1', 0)).resolves.toEqual({
      kind: 'answer',
      value,
    });
  });

  it('passes on the host’s refusal of a record', async () => {
    const refusal = {
      kind: 'refused',
      reason: 'hidden-information',
      sequence: null,
      message: 'Not while the battle hides things.',
    };
    answer = json(refusal);
    await expect(client().record('match-1', 0)).resolves.toEqual({
      kind: 'answer',
      value: refusal,
    });
  });

  it('takes a record page far over the small limit', async () => {
    answer = json({
      ...COPY,
      entries: [
        { ...COPY.entries[0], event: { text: 'x'.repeat(200 * 1024) } },
      ],
    });
    await expect(client().record('match-1', 0)).resolves.toMatchObject({
      kind: 'answer',
    });
  });

  it('says not joined when the door does not know the session', async () => {
    answer = reply(403, '<!doctype html>');
    await expect(client().game()).resolves.toMatchObject({
      kind: 'refused',
      reason: 'not-joined',
    });
  });

  it('follows no redirect', async () => {
    answer = reply(302, '', {
      Location: `http://127.0.0.1:${port}/elsewhere`,
    });
    await expect(client().game()).resolves.toMatchObject({
      reason: 'not-a-door',
    });
    expect(seen.map((one) => one.url)).toEqual(['/api/door/game']);
  });

  it.each([
    ['text that is not JSON', 'oops {'],
    ['JSON of another shape', JSON.stringify({ kind: 'battle' })],
    [
      'an answer over 64 kB',
      JSON.stringify({ ...GAME, pad: 'x'.repeat(70000) }),
    ],
  ])('refuses %s', async (_name, body) => {
    answer = reply(200, body);
    await expect(client().game()).resolves.toMatchObject({
      reason: 'not-a-door',
    });
    await expect(client().identity()).resolves.toMatchObject({
      reason: 'not-a-door',
    });
  });

  it.each([
    ['a sequence that is not an integer', { sequence: 1.5 }],
    ['an event that is not an object', { event: [] }],
    ['a missing signature', { signature: undefined }],
  ])('refuses a record with %s', async (_name, change) => {
    answer = json({ ...COPY, entries: [{ ...COPY.entries[0], ...change }] });
    await expect(client().record('match-1', 0)).resolves.toMatchObject({
      reason: 'not-a-door',
    });
  });

  it('refuses a record page over 8 MB', async () => {
    answer = reply(200, 'x'.repeat(8 * 1024 * 1024 + 1));
    await expect(client().record('match-1', 0)).resolves.toMatchObject({
      reason: 'not-a-door',
    });
  });

  it.each([
    ['says nothing', () => undefined],
    [
      'only drips',
      (_req: IncomingMessage, res: ServerResponse) => {
        res.writeHead(200);
        const drip = setInterval(() => res.write(' '), 20);
        res.on('close', () => clearInterval(drip));
      },
    ],
  ])('gives up on a host that %s', async (_name, slow) => {
    answer = slow;
    await expect(client({ timeoutMs: 200 }).game()).resolves.toMatchObject({
      reason: 'unreachable',
    });
  });

  it('says unreachable when the answer is cut short', async () => {
    answer = (_req, res) => {
      res.writeHead(200, { 'Content-Length': '100' });
      res.write('{', () => res.destroy());
    };
    await expect(client().game()).resolves.toMatchObject({
      reason: 'unreachable',
    });
  });
});

describe('asking the host to allow this device', () => {
  const nonce = 'A'.repeat(43);
  const waiting = { ticket: 'B'.repeat(43), word: 'Cedar' };
  const proof = { name: 'Robin', publicKey: 'key+', nonce, signature: 'sig/=' };

  it('posts the proof and checks only the ticket until it gets a real session', async () => {
    const door = client();
    answer = json({ nonce, matchId: GAME.matchId });
    await expect(door.challenge('Robin')).resolves.toEqual({
      kind: 'answer',
      value: { nonce, matchId: GAME.matchId },
    });
    answer = reply(202, JSON.stringify(waiting));
    await expect(door.request(proof)).resolves.toEqual({
      kind: 'waiting',
      ...waiting,
    });
    await expect(door.check(waiting.ticket)).resolves.toEqual({
      kind: 'waiting',
      ...waiting,
    });
    answer = joined;
    await expect(door.check(waiting.ticket)).resolves.toEqual({
      kind: 'joined',
      session: SESSION,
    });
    answer = json(GAME);
    await door.game();
    expect(seen[4].headers.cookie).toBe(SESSION);
    expect(
      seen
        .slice(0, 4)
        .map(({ url, method, body }) => [
          method,
          url,
          Object.fromEntries(new URLSearchParams(body)),
        ]),
    ).toEqual([
      ['POST', '/door/challenge', { name: 'Robin' }],
      ['POST', '/door/request', proof],
      ['POST', '/door/check', { ticket: waiting.ticket }],
      ['POST', '/door/check', { ticket: waiting.ticket }],
    ]);
  });

  it('takes a remembered device straight in and gives a neutral reply after a missed pickup', async () => {
    answer = joined;
    const door = client();
    await expect(door.request(proof)).resolves.toEqual({
      kind: 'joined',
      session: SESSION,
    });
    answer = json(GAME);
    await door.game();
    expect(seen[1].headers.cookie).toBe(SESSION);
    answer = reply(403);
    await expect(door.check(waiting.ticket)).resolves.toMatchObject({
      kind: 'refused',
      message:
        'We couldn’t confirm approval. Choose Ask to Join again. An invitation code works for an open lobby or a campaign.',
    });
  });

  it('says that the host declined when the door says so', async () => {
    answer = reply(403, JSON.stringify({ declined: true }));
    await expect(client().check(waiting.ticket)).resolves.toMatchObject({
      kind: 'refused',
      message:
        'The host declined. Speak to them before you ask again. An invitation code works for an open lobby or a campaign.',
    });
  });

  it('distinguishes a full guest list from a temporary request limit', async () => {
    answer = reply(503);
    await expect(client().request(proof)).resolves.toMatchObject({
      kind: 'refused',
      message: 'No more players can join.',
    });
  });

  it.each([403, 429])(
    'gives device guidance for %i without blaming a code or the host',
    async (status) => {
      answer = reply(status);
      const door = client();
      for (const attempt of [
        door.challenge('Robin'),
        door.request(proof),
        door.check(waiting.ticket),
      ]) {
        await expect(attempt).resolves.toMatchObject({
          kind: 'refused',
          message:
            status === 429
              ? 'Too many requests. Try again in two minutes.'
              : expect.stringMatching(
                  /couldn’t confirm approval.*Ask to Join.*open lobby/,
                ),
        });
      }
    },
  );

  it('refuses a malformed challenge, check word, ticket or grant', async () => {
    const door = client();
    answer = json({ nonce: 'short', matchId: GAME.matchId });
    await expect(door.challenge('Robin')).resolves.toMatchObject({
      kind: 'refused',
    });
    for (const invalid of [
      { ...waiting, word: '<input>' },
      { ...waiting, ticket: 'short' },
    ]) {
      answer = reply(202, JSON.stringify(invalid));
      await expect(door.request(proof)).resolves.toMatchObject({
        kind: 'refused',
      });
    }
    answer = reply(303);
    await expect(door.check(waiting.ticket)).resolves.toMatchObject({
      kind: 'refused',
    });
  });
});

it('names the seat transfer event it can read and accepts an update notice in one response', async () => {
  const refusal = {
    kind: 'refused',
    reason: 'other-record',
    sequence: null,
    message: 'Update MekStation to keep this battle.',
  };
  answer = json(refusal);
  await expect(client().record('match-1', 0)).resolves.toEqual({
    kind: 'answer',
    value: refusal,
  });
  expect(seen).toHaveLength(1);
  expect(seen[0].headers['x-mekstation-record-features']).toBe(
    'player_device_changed',
  );
});

it('never falls back to an unbound join on an older host', async () => {
  answer = reply(403);
  const result = await client().join({
    code: 'ABCDEFGH',
    name: 'Robin',
    returnMatchId: 'match-1',
  });
  expect(result.kind).toBe('refused');
  expect(seen.map((req) => req.url)).toEqual(['/door/return']);
  expect(new URLSearchParams(seen[0].body).get('returnMatchId')).toBe(
    'match-1',
  );
});
