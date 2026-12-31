/**
 * Which API requests wait for a running battle that is not recovered yet. Every
 * route file is walked: a route added later waits until it is listed here.
 *
 * @jest-environment node
 */
import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import {
  _dropMatchHostRegistrySlot,
  matchHostRegistrySlot,
} from '@/lib/multiplayer/server/matchHostRegistrySlot';

import { battlesBeforeApiRequest, battlesPutOff } from '../putOffBattles';

const API_ROOT = join(process.cwd(), 'src/pages/api');
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? entry.name === '__tests__'
        ? []
        : files(join(dir, entry.name))
      : [join(dir, entry.name)],
  );
}

const routes = files(API_ROOT)
  .map((file) =>
    `/api/${relative(API_ROOT, file).split(sep).join('/')}`
      .replace(/\.tsx?$/, '')
      .replace(/\/index$/, ''),
  )
  .sort();

/** The address of a route file with `value` in each `[name]`. */
const address = (route: string, value: string) =>
  route.replace(/\[[^\]]+\]/g, value);

beforeEach(() => {
  matchHostRegistrySlot().putOff = new Map([
    ['battle', { names: ['battle'] }],
    ['mission', { names: ['mission', 'session', 'campaign'] }],
    ['done', { names: ['done', 'session'], settled: true }],
  ]);
});
afterEach(() => void _dropMatchHostRegistrySlot());

/** A route added to one of these folders has to be judged, too. */
const FREE_READS = [
  '/api/campaigns',
  '/api/catalog',
  '/api/chassis',
  '/api/database-version',
  '/api/encounters',
  '/api/encounters/[id]',
  '/api/encounters/[id]/battle-rules',
  '/api/encounters/[id]/clone',
  '/api/encounters/[id]/hosted-link',
  '/api/encounters/[id]/launch',
  '/api/encounters/[id]/opponent-force',
  '/api/encounters/[id]/player-force',
  '/api/encounters/[id]/session',
  '/api/encounters/[id]/template',
  '/api/encounters/[id]/validate',
  '/api/encounters/seed-samples',
  '/api/equipment',
  '/api/equipment/catalog',
  '/api/forces',
  '/api/forces/[id]',
  '/api/forces/[id]/clone',
  '/api/forces/[id]/validate',
  '/api/forces/assignments/[id]',
  '/api/forces/assignments/swap',
  '/api/health',
  '/api/multiplayer/away-games',
  '/api/multiplayer/history',
  '/api/multiplayer/home-door',
  '/api/multiplayer/invites/[roomCode]',
  '/api/multiplayer/lobbies',
  '/api/pilots',
  '/api/pilots/[id]',
  '/api/pilots/[id]/buy-edge',
  '/api/pilots/[id]/improve-gunnery',
  '/api/pilots/[id]/improve-piloting',
  '/api/pilots/[id]/learn-trade',
  '/api/pilots/[id]/purchase-ability',
  '/api/pilots/[id]/train-command-skill',
  '/api/pilots/[id]/train-trade-skill',
  '/api/pilots/campaign-roster',
  '/api/replay-library',
  '/api/replay-library/[source]/[gameId]',
  '/api/replay-library/encounter',
  '/api/replay-library/quick',
  '/api/units',
  '/api/units/custom',
  '/api/units/custom/[id]',
  '/api/units/custom/[id]/eligibility',
  '/api/units/custom/[id]/export',
  '/api/units/custom/[id]/revert/[version]',
  '/api/units/custom/[id]/versions',
  '/api/units/custom/[id]/versions/[version]',
  '/api/units/custom/combat-catalog',
  '/api/units/custom/export',
  '/api/units/custom/suggest-name',
  '/api/units/import',
  '/api/vault/contacts',
  '/api/vault/contacts/[id]',
  '/api/vault/folders',
  '/api/vault/folders/[id]',
  '/api/vault/folders/[id]/items',
  '/api/vault/folders/[id]/share',
  '/api/vault/identity',
  '/api/vault/identity/password',
  '/api/vault/identity/unlock',
  '/api/vault/permissions/bulk',
  '/api/vault/share',
  '/api/vault/share/[id]',
  '/api/vault/share/redeem',
  '/api/vault/shared',
  '/api/vault/shared/[scope]/[id]',
  '/api/vault/sign',
  '/api/vault/sync',
];
const SIGN_IN = ['/api/multiplayer/auth/token', '/api/vault/identity/unlock'];

it('lets through exactly these, whatever they name', () => {
  for (const method of METHODS) {
    const free = routes.filter(
      (route) =>
        battlesBeforeApiRequest(method, address(route, 'mission')).length === 0,
    );
    expect(free).toEqual(method === 'GET' ? FREE_READS : SIGN_IN);
  }
});

it('makes a request about one game wait for its battles alone', () => {
  const aboutOne = routes.filter(
    (route) =>
      route.includes('[') &&
      battlesBeforeApiRequest('PUT', address(route, 'other')).length === 0,
  );
  expect(aboutOne.every((route) => /matches|campaigns/.test(route))).toBe(true);
  for (const route of aboutOne)
    for (const method of METHODS) {
      const waits = (name: string) =>
        battlesBeforeApiRequest(method, address(route, name));
      expect(waits('battle')).toEqual(['battle']);
      for (const name of ['mission', 'session', 'campaign'])
        expect(waits(name)).toEqual(['mission']);
      expect(waits('done')).toEqual([]);
    }
  expect(aboutOne).toContain('/api/campaigns/[id]');
  expect(aboutOne).toContain('/api/multiplayer/matches/[id]/battles');
  expect(aboutOne).toContain('/api/matches/[id]/export');
});

it('takes no fixed route for the name of a game', () => {
  const fixed = ['campaigns', 'matches', 'multiplayer/matches'].flatMap(
    (folder) =>
      routes.filter(
        (route) =>
          route.startsWith(`/api/${folder}/`) &&
          !route.startsWith(`/api/${folder}/[`),
      ),
  );
  expect(fixed).toEqual(['/api/campaigns/redeem']);
  for (const route of fixed)
    expect(battlesBeforeApiRequest('POST', route)).toEqual(battlesPutOff());
});

it.each([
  ['POST', '/api/campaigns/redeem'],
  ['GET', '/api/later/route'],
  // Next resolves the dots and decodes the name, so these reach the campaign.
  ['GET', '/api/units/../campaigns/campaign'],
  ['PUT', '/api/campaigns/c%61mpaign'],
  ['PUT', '/api//campaigns/campaign'],
  ['PUT', '/API/campaigns/campaign'],
])('makes %s %s wait for all', (method, path) => {
  expect(battlesBeforeApiRequest(method, path)).toEqual(['battle', 'mission']);
});
