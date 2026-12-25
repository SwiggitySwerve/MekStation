/**
 * The server saves a finished match between players to the Replay Library, from
 * its own stored events, and retries what it could not write.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { sideAssignmentsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { deleteReplay } from '@/lib/replay-library/deleteReplay';
import { readReplayIndex } from '@/lib/replay-library/index-reader';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { GameSide, ReplaySource } from '@/types/gameplay';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { DurableMatchStore } from '../DurableMatchStore';
import { readMatchHistory } from '../matchHistory';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import { retryUnsavedReplays } from '../publishMatchReplay';
import { ServerMatchHost } from '../ServerMatchHost';
import { createPersistedHost } from './matchHostPersistence.test-helpers';
import {
  headOf,
  recordingSocket,
  type IWireFrame,
} from './viewerHead.test-helpers';

const AT = '2026-12-14T00:00:00.000Z';
const ALICE = 'pid_alice';
const BOB = 'pid_bob';
let library: string;
let store: DurableMatchStore;
const hosts: ServerMatchHost[] = [];

const repository = process.cwd();

beforeEach(async () => {
  // The unit catalog is fetched; serve it from the repository.
  const realFetch = globalThis.fetch;
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), 'http://localhost');
    const data: unknown = JSON.parse(
      await readFile(
        path.join(repository, 'public', decodeURIComponent(pathname)),
        'utf8',
      ),
    );
    return { ...(await realFetch(input, init)), json: async () => data };
  });
  library = await mkdtemp(path.join(tmpdir(), 'match-replay-'));
  resetSQLiteService();
  resetUnitRepository();
  getSQLiteService({ path: path.join(library, 'app.db') }).initialize();
  store = new DurableMatchStore({
    path: ':memory:',
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
  jest.replaceProperty(process.env, 'NODE_ENV', 'development');
});

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.closeMatch();
  jest.restoreAllMocks();
  store.close();
  resetSQLiteService();
  await rm(library, { recursive: true, force: true });
});

/** A running 1v1 match; Bob gave no name, so his seat holds his id. */
function meta(matchId: string): IMatchMeta {
  const seat = (side: string, playerId: string, displayName: string) => ({
    slotId: `${side}-1`,
    side,
    seatNumber: 1,
    occupant: { playerId, displayName },
    kind: 'human' as const,
    ready: true,
  });
  const base: IMatchMeta = {
    matchId,
    hostPlayerId: ALICE,
    playerIds: [ALICE, BOB],
    sideAssignments: [
      { playerId: ALICE, side: 'player' },
      { playerId: BOB, side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5, fogOfWar: true },
    layout: '1v1',
    seats: [seat('Alpha', ALICE, 'Alice'), seat('Bravo', BOB, BOB)],
  };
  return { ...base, unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 4) };
}

/**
 * Only the library goes to the temporary folder. Called once the host is built,
 * because the unit catalog is read from the repository.
 */
function useLibrary(): void {
  jest.spyOn(process, 'cwd').mockReturnValue(library);
}

/** The same match with Alice at both ends of the table. */
function meta1Player(matchId: string): IMatchMeta {
  const match = meta(matchId);
  const seats = match.seats!.map((seat) => ({
    ...seat,
    occupant: { playerId: ALICE, displayName: 'Alice' },
  }));
  return {
    ...match,
    config: { ...match.config, fogOfWar: false },
    playerIds: [ALICE],
    seats,
    sideAssignments: sideAssignmentsOfSeats(seats),
  };
}

/** Hosts the match and has the second side give up, which ends it. */
async function play(
  matchId: string,
  match = meta(matchId),
  beforeEnd?: () => void,
): Promise<void> {
  const loser = match.seats![1]!.occupant!.playerId;
  await store.createMatch(match);
  const bootstrap = await buildMatchHostBootstrapFromMeta(match);
  const host = await createPersistedHost(() =>
    ServerMatchHost.create(matchId, store, bootstrap),
  );
  hosts.push(host);
  useLibrary();
  const received: IWireFrame[] = [];
  await host.sendReplay(recordingSocket(received), 0, loser);
  beforeEnd?.();
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: loser,
      intentId: `concede-${matchId}`,
      intent: { kind: 'Concede', side: GameSide.Opponent },
      expectedHead: headOf(received),
    },
    'loser-connection',
    loser,
  );
  expect((await store.getMatchMeta(matchId)).status).toBe('completed');
}

it('files a finished match under PvP, naming both sides, with its BV', async () => {
  await play('pvp-ended');

  const [entry, ...more] = await readReplayIndex();
  expect(more).toEqual([]);
  expect(entry).toMatchObject({
    id: 'pvp-ended',
    replaySource: ReplaySource.PvP,
    matchId: 'pvp-ended',
    playerName: 'Alice',
    opponentName: 'Player',
    winner: GameSide.Player,
  });
  expect(entry!.bvTotal).toBeGreaterThan(0);
  const raw = await readFile(
    path.join(library, 'simulation-reports', 'pvp', 'pvp-ended.jsonl'),
    'utf8',
  );
  const loaded = loadReplayLibraryNdjson(raw, 'pvp-ended');
  if (loaded.kind !== 'loaded') throw new Error('The replay did not load');
  expect(loaded.events).toHaveLength(
    (await store.getEvents('pvp-ended')).length,
  );
});

it('tells the sides of one player apart, in the library and the history', async () => {
  await play('one-player', meta1Player('one-player'));

  expect(await readReplayIndex()).toMatchObject([
    { playerName: 'Alice (Alpha)', opponentName: 'Alice (Bravo)' },
  ]);
  const { matches } = await readMatchHistory(store, ALICE);
  expect(matches).toMatchObject([
    {
      sides: [['Alice (Alpha)'], ['Alice (Bravo)']],
      result: { kind: 'winner', players: ['Alice (Alpha)'] },
    },
  ]);
});

it('never writes a deleted replay again', async () => {
  await play('pvp-deleted');
  expect(await deleteReplay('pvp-deleted')).toBe(true);

  await retryUnsavedReplays(store);

  expect(await readReplayIndex()).toEqual([]);
});

it('reads a closed match without an ending only from the database', async () => {
  await store.createMatch(meta('pvp-abandoned'));
  await store.closeMatch('pvp-abandoned');
  useLibrary();
  const reads = jest.spyOn(store, 'getEvents');

  expect(store.replayMarks.listUnchecked()).toEqual([
    { matchId: 'pvp-abandoned', ended: false },
  ]);
  await retryUnsavedReplays(store);

  expect(reads).not.toHaveBeenCalled();
  expect(store.replayMarks.listUnchecked()).toEqual([]);
  expect(store.replayMarks.isSaved('pvp-abandoned')).toBe(false);
  expect(await readReplayIndex()).toEqual([]);
});

it('logs a replay it cannot write and writes it on a later start', async () => {
  const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});
  // The library folder cannot be made while a file holds its name.
  await writeFile(path.join(library, 'simulation-reports'), 'in the way');

  await play('pvp-blocked');
  await expect(retryUnsavedReplays(store)).resolves.toBeUndefined();
  expect(errors).toHaveBeenCalled();
  expect(store.replayMarks.isSaved('pvp-blocked')).toBe(false);

  await rm(path.join(library, 'simulation-reports'));
  await retryUnsavedReplays(store);

  expect((await readReplayIndex()).map(({ id }) => id)).toEqual([
    'pvp-blocked',
  ]);
  expect(store.replayMarks.isSaved('pvp-blocked')).toBe(true);
});

/** Alice's Atlas from her own library against a stock one. */
function savedAtlas(matchId: string): {
  readonly design: string;
  readonly match: IMatchMeta;
} {
  const saved = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'Workshop',
    data: { ...atlas, variant: 'Workshop' },
  });
  if (!saved.success || !saved.data) throw new Error('not saved');
  const design = saved.data.id;
  const match = meta(matchId);
  return {
    design,
    match: {
      ...match,
      unitBootstrap: match.unitBootstrap?.map((unit) => ({
        ...unit,
        unitRef: unit.side === GameSide.Player ? design : 'atlas-as7-d',
      })),
    },
  };
}

it('files a match with a saved design with its BV', async () => {
  const { match } = savedAtlas('pvp-saved-design');
  await play('pvp-saved-design', match);

  // An Atlas AS7-D is worth 1,897.
  const [entry] = await readReplayIndex();
  expect(entry!.bvTotal).toBe(2 * 1897);
});

it.each(['edited', 'deleted'])(
  'shows no BV when a design was %s during the match',
  async (change) => {
    const { design, match } = savedAtlas('pvp-changed-design');
    await play('pvp-changed-design', match, () => {
      const units = getUnitRepository();
      const { success } =
        change === 'deleted'
          ? units.delete(design)
          : units.update(design, {
              data: {
                ...atlas,
                variant: 'Workshop',
                heatSinks: { type: 'SINGLE', count: 10 },
              },
            });
      if (!success) throw new Error('not changed');
    });

    const [entry] = await readReplayIndex();
    expect(entry).toMatchObject({ id: 'pvp-changed-design', bvTotal: null });
  },
);
