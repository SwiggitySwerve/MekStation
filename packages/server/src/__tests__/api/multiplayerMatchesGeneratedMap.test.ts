/**
 * A hosted match on a generated map: what is taken, kept and told of it, and
 * where its units start.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { matchMetaFor } from '@/lib/multiplayer/server/fogMatchMeta';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { occupySeat } from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import { MatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import { buildMatchHostBootstrapFromMeta } from '@/lib/multiplayer/server/matchUnitBootstrap';
import { buildHostSession } from '@/lib/multiplayer/server/ServerMatchHostBootstrap';
import handler from '@/pages/api/multiplayer/matches';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  wetStarts,
  wetValley,
} from '@/utils/gameplay/battlefield/__tests__/wetStarts';
import { readBattleDeployment } from '@/utils/gameplay/deployPlacement';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';

import { strictCatalogFetch } from '../../lib/multiplayer/server/__tests__/publicCatalogFetch.test-helpers';
import { mockReqRes } from './nextApiMocks';

jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: jest.fn().mockResolvedValue({
    ok: true,
    playerId: 'pid_host',
    publicKey: 'host-public-key',
  }),
}));

const { board, origin } = wetValley();
const registries: MatchHostRegistry[] = [];

/** A server as it is after a start: it knows only what is stored. */
function server(): MatchHostRegistry {
  const registry = new MatchHostRegistry({ store: getDefaultMatchStore() });
  registries.push(registry);
  return registry;
}

beforeEach(() => {
  _resetDefaultMatchStore();
  _resetRateLimitBucketsForTests();
});
const realFetch = global.fetch;
beforeAll(() => {
  global.fetch = strictCatalogFetch();
});
afterAll(() => {
  global.fetch = realFetch;
  resetCanonicalUnitService();
});
afterEach(() => registries.splice(0).forEach((each) => each._reset()));

async function send(
  config: object,
  more: object = { unitBootstrap: undefined },
): Promise<{ status: number; body: { meta: IMatchMeta; error: string } }> {
  const { req, res, result } = mockReqRes({
    method: 'POST',
    headers: { host: 'test.local' },
    body: {
      config: { mapRadius: board.radius, turnLimit: 20, ...config },
      layout: '4v4',
      displayName: 'Host',
      ...more,
    },
  });
  await handler(req, res);
  return { status: result.statusCode, body: result.body as never };
}

async function created(config: object): Promise<IMatchMeta> {
  const { status, body } = await send(config);
  expect([status, body.error]).toEqual([201, undefined]);
  return getDefaultMatchStore().getMatchMeta(body.meta.matchId);
}

/** The opening as the server makes it from the settings alone. */
async function opening(meta: IMatchMeta): Promise<readonly IGameEvent[]> {
  const { session } = buildHostSession(
    await buildMatchHostBootstrapFromMeta(JSON.parse(JSON.stringify(meta)), {
      diceSeed: 7,
    }),
  );
  return session.getSession().events;
}
/** The start hex of each unit, in the order of the opening. */
const placesOf = (events: readonly IGameEvent[]): readonly string[] =>
  readBattleDeployment(
    events[0]!.payload as IGameCreatedPayload,
  ).placements.map(({ position }) => coordToKey(position));

describe('a hosted match on a generated map', () => {
  it('starts nobody in water, also after a restart before the battle', async () => {
    const meta = await created({ board, onGeneratedMap: true });
    expect(meta.config).toMatchObject({ board, onGeneratedMap: true });
    const first = await opening(meta);
    expect(wetStarts(first)).toEqual([]);
    expect(placesOf(await opening(meta))).toEqual(placesOf(first));

    // The first server stores the opening; the next one reads it.
    await server().getOrCreate(meta.matchId);
    const store = getDefaultMatchStore();
    const stored = await store.getEvents(meta.matchId);
    expect(placesOf(stored)).toEqual(placesOf(first));
    await server().getOrCreate(meta.matchId);
    expect(await store.getEvents(meta.matchId)).toEqual(stored);
    // No replay says that the map was generated.
    expect(JSON.stringify(stored)).not.toMatch(
      /onGeneratedMap|preferOpenStarts|"origin"/,
    );
  });

  it('starts hidden sides on dry ground too', async () => {
    const meta = await created({ board, onGeneratedMap: true });
    // A launch fills in the units chosen in the lobby and builds from this.
    const hidden = { ...meta, config: { ...meta.config, fogOfWar: true } };
    const events = await opening(hidden);
    expect(wetStarts(events)).toEqual([]);
    expect(placesOf(events)).not.toEqual(placesOf(await opening(meta)));
  });

  it('keeps settings without the word, and their start places', async () => {
    const meta = await created({ board });
    expect(meta.config).not.toHaveProperty('onGeneratedMap');
    const events = await opening(meta);
    expect(wetStarts(events)).not.toEqual([]);
    // As they were before there was a word for it.
    expect(placesOf(events)).toEqual(
      [5, -5].flatMap((r) => [-2, -1, 0, 1].map((q) => `${q},${r}`)),
    );
  });

  it('refuses the word without a board, and the recipe always', async () => {
    const wordOnly = await send({ onGeneratedMap: true });
    expect(wordOnly.status).toBe(400);
    for (const extra of [{ origin }, { recipe: origin.recipe }])
      expect((await send({ board, ...extra })).status).toBe(400);
  });

  it('refuses a long board with a sentence', async () => {
    const { status, body } = await send({ board: { ...board, halfWidth: 11 } });
    expect([status, body.error]).toEqual([400, SANDBOX_ONLY]);
  });

  it('tells a seated guest the board and the word, and nothing else new', async () => {
    const without = await created({ board });
    const meta = await created({ board, onGeneratedMap: true });
    const seat = (match: IMatchMeta): IMatchMeta => ({
      ...match,
      seats: occupySeat(match.seats!, 'bravo-1', {
        playerId: 'pid_guest',
        displayName: 'Gil',
      }),
    });
    const read = matchMetaFor(seat(meta), 'pid_guest');
    const before = matchMetaFor(seat(without), 'pid_guest');
    expect(Object.keys(read).sort()).toEqual(Object.keys(before).sort());
    expect(read.config).toEqual({ ...before.config, onGeneratedMap: true });
    expect(JSON.stringify(read)).not.toMatch(/"origin"|"recipe"|"site"/);
  });
});
