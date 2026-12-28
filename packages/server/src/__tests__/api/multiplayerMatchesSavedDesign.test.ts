/**
 * A match with a saved design keeps the design it was created with: the
 * library may be edited or emptied before anyone opens the lobby.
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import {
  _resetMatchHostRegistry,
  getMatchHostRegistry,
} from '@/lib/multiplayer/server/MatchHostRegistry';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { makeTempFolder } from '@/test-utils/tempFolders';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { publicCatalogFetch } from '../../lib/multiplayer/server/__tests__/publicCatalogFetch.test-helpers';
import { postCreateFromLoopback } from './loopbackCreate.test-helpers';

jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: jest.fn().mockResolvedValue({
    ok: true,
    playerId: 'pid_host',
    publicKey: 'host-public-key',
  }),
}));

const realFetch = global.fetch;
let folder = '';

beforeEach(() => {
  folder = makeTempFolder('match-saved-design-');
  resetSQLiteService();
  resetUnitRepository();
  getSQLiteService({ path: path.join(folder, 'library.db') }).initialize();
  _resetDefaultMatchStore();
  _resetMatchHostRegistry();
  _resetRateLimitBucketsForTests();
  resetCanonicalUnitService();
  global.fetch = publicCatalogFetch();
});

afterEach(async () => {
  _resetMatchHostRegistry();
  _resetDefaultMatchStore();
  resetUnitRepository();
  resetSQLiteService();
  resetCanonicalUnitService();
  global.fetch = realFetch;
  await rm(folder, { recursive: true, force: true });
});

it('battles with the design as it was at Create Match', async () => {
  const saved = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'Workshop',
    data: { ...atlas, variant: 'Workshop' },
  });
  if (!saved.success || !saved.data) throw new Error('not saved');
  const unitRef = saved.data.id;

  const created = await postCreateFromLoopback({
    config: { mapRadius: 6, turnLimit: 10 },
    layout: '1v1',
    displayName: 'Host',
    unitBootstrap: [
      { unitId: `player-1-${unitRef}`, unitRef, side: 'player' },
      {
        unitId: 'opponent-1-marauder-mad-3r',
        unitRef: 'marauder-mad-3r',
        side: 'opponent',
      },
    ],
  });
  expect(created.statusCode).toBe(201);
  const { matchId } = created.body as { matchId: string };
  expect(getUnitRepository().delete(unitRef).success).toBe(true);

  const host = await getMatchHostRegistry().getOrCreate(matchId);
  expect(host).not.toBeNull();
  const [opening] = await getDefaultMatchStore().getEvents(matchId, 0);
  expect(opening).toMatchObject({
    type: GameEventType.GameCreated,
    payload: {
      units: [
        {
          name: 'Atlas Workshop',
          unitRef,
          customUnitDefinition: { variant: 'Workshop' },
        },
        { unitRef: 'marauder-mad-3r' },
      ],
    },
  });
});
