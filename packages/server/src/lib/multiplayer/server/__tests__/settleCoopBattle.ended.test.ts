/**
 * @jest-environment node
 *
 * The host ends a battle while the server is asked to settle it, and both wait
 * for the same rebuild of the battle. Only one of them may have its way: a
 * battle that was ended and then settled would count beside its replacement.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import settleHandler from '@/pages/api/multiplayer/matches/[id]/settle';
import { logger } from '@/utils/logger';

import { getMatchHostRegistry } from '../MatchHostRegistry';
import { ServerMatchHost } from '../ServerMatchHost';
import { missionRequest } from './coopMissionCreate.fixture';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';
import { campaignBody, type Fixture } from './settleCoopBattle.harness';

jest.setTimeout(60_000);

let fixture: Fixture;
let matchId: string;

/** Asks a route about the battle as its host; answers the HTTP status. */
async function ask(
  handler: NextApiHandler,
  method: 'POST' | 'DELETE',
): Promise<number> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id: matchId },
    headers: {
      host: '127.0.0.1:3600',
      authorization: `Bearer ${fixture.host.wireToken}`,
    },
  });
  await handler(req, res);
  return res.statusCode;
}

/** Lets other work run until the condition holds. */
async function until(ready: () => boolean): Promise<void> {
  while (!ready()) await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(async () => {
  fixture = await openRouteFixture();
  jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  const reply = await post(missionRequest(fixture.entry), fixture.host);
  expect(reply.status).toBe(201);
  matchId = MissionReplySchema.parse(reply.body).matchId;
  await getMatchHostRegistry().get(matchId)?.whenIdle();
  await getMatchHostRegistry().releaseIdle(0);
  expect(getMatchHostRegistry().get(matchId)).toBeNull();
});

afterEach(async () => {
  await fixture.close();
  jest.restoreAllMocks();
});

it.each(['settle', 'end'] as const)(
  'either ends or settles a battle both wait for, %s first',
  async (earlier) => {
    const registry = getMatchHostRegistry();
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const recover = ServerMatchHost.recover;
    const load = jest
      .spyOn(ServerMatchHost, 'recover')
      .mockImplementationOnce(async (...args) => {
        await held;
        return recover.call(ServerMatchHost, ...args);
      });
    const opens = jest.spyOn(registry, 'getOrCreate');
    const closes = jest.spyOn(registry, 'closeMatch');
    const settle = async () => {
      const before = opens.mock.calls.length;
      const answer = ask(settleHandler, 'POST');
      await until(() => opens.mock.calls.length > before);
      return { answer };
    };
    const end = async () => {
      const answer = ask(matchHandler, 'DELETE');
      await until(() => closes.mock.calls.length > 0);
      return { answer };
    };

    void registry.getOrCreate(matchId);
    await until(() => load.mock.calls.length > 0);
    const first = await (earlier === 'settle' ? settle() : end());
    const second = await (earlier === 'settle' ? end() : settle());
    release();
    const answers = [await first.answer, await second.answer];
    await until(() => !registry.isSettling(matchId));

    const [settled, ended] =
      earlier === 'settle' ? answers : [answers[1], answers[0]];
    expect([settled === 202, ended === 200].filter(Boolean)).toHaveLength(1);
    expect(campaignBody(fixture).processedBattleIds ?? []).toEqual(
      settled === 202 ? [matchId] : [],
    );
  },
);
