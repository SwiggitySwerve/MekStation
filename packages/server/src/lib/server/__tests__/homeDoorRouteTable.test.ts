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
  return [ROOM, 'other'].map(
    (value) => `/api/${path.replace(/\[[^\]]+\]/g, value)}`,
  );
}

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

describe('home door route table', () => {
  const all = files(API_ROOT);

  it('walks the real route files', () => {
    expect(all.length).toBeGreaterThan(90);
  });

  it('reaches exactly the listed routes, and only for this battle', () => {
    const reachable = all.flatMap((file) =>
      addresses(file).flatMap((target) =>
        METHODS.filter(
          (method) =>
            allowedDoorRoute(method, target, { roomCode: ROOM }) !== null,
        ).map((method) => `${method} ${target}`),
      ),
    );
    expect(reachable).toEqual([`GET /api/multiplayer/invites/${ROOM}`]);
  });
});
