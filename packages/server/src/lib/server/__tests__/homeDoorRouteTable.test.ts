/**
 * Every API route file is walked: a route added later is refused at the home
 * door until it is listed here and in the door's allow list.
 *
 * @jest-environment node
 */
import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { allowedDoorRoute } from '../homeDoorPolicy';

const API_ROOT = join(process.cwd(), 'src/pages/api');
const ROOM = 'ABC234';

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? entry.name === '__tests__'
        ? []
        : files(join(dir, entry.name))
      : [join(dir, entry.name)],
  );
}

/** The addresses a route file answers, with the battle's code and others. */
function addresses(file: string): string[] {
  const path = relative(API_ROOT, file)
    .split(sep)
    .join('/')
    .replace(/\.tsx?$/, '')
    .replace(/(^|\/)index$/, '');
  const values = path.includes('[') ? [ROOM, 'other'] : [ROOM];
  return values.map((value) => `/api/${path.replace(/\[[^\]]+\]/g, value)}`);
}

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

describe('home door route table', () => {
  const all = files(API_ROOT);

  it('walks the real route files', () => {
    expect(all.length).toBeGreaterThan(90);
  });

  const reachable = (game: Parameters<typeof allowedDoorRoute>[2]) =>
    all.flatMap((file) =>
      addresses(file).flatMap((target) =>
        METHODS.filter(
          (method) => allowedDoorRoute(method, target, game, 'pid_me') !== null,
        ).map((method) => `${method} ${target}`),
      ),
    );

  it('reaches exactly the listed routes, and only for this battle', () => {
    expect(reachable({ matchId: 'match-1', roomCode: ROOM })).toEqual([
      `GET /api/multiplayer/invites/${ROOM}`,
    ]);
  });

  it('reaches exactly the listed routes for a co-op campaign', () => {
    // Routes that need a query are in homeDoorPolicy.test.ts.
    expect(
      reachable({ matchId: ROOM, roomCode: ROOM, campaignId: ROOM }),
    ).toEqual([
      `GET /api/campaigns/${ROOM}/assigned-design`,
      `GET /api/campaigns/${ROOM}/head`,
      `GET /api/campaigns/${ROOM}`,
      `GET /api/encounters/${ROOM}`,
      'GET /api/encounters/other',
      `GET /api/encounters/${ROOM}/validate`,
      'GET /api/encounters/other/validate',
      'GET /api/encounters',
      `GET /api/multiplayer/matches/${ROOM}/battles`,
      `GET /api/multiplayer/matches/${ROOM}/participants`,
      'GET /api/units/custom/combat-catalog',
      'GET /api/units',
    ]);
  });
});
