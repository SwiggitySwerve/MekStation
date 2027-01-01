/**
 * Opens the battle of a filled lobby on ground with a tunnel, which no map of
 * the lobby has yet. For `e2e/hosted-tunnel.spec.ts`, while its server is down:
 * the saved data gets what `LaunchMatch` would write, only for other ground.
 *
 *   node --import tsx scripts/e2e/openTunnelBattle.ts <data folder> <match id> <open|hidden>
 */
import Database from 'better-sqlite3';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { buildMatchHostBootstrapFromMeta } from '@/lib/multiplayer/server/matchUnitBootstrap';
import { ServerMatchHost } from '@/lib/multiplayer/server/ServerMatchHost';
import { buildHostSession } from '@/lib/multiplayer/server/ServerMatchHostBootstrap';
import { sideAssignmentsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { installCatalogJsonReader } from '@/services/units/CanonicalUnitService';
import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

const MOLE = 'platoon';
/** In the half of the other player, in sight of their unit. */
const EXIT = { q: 0, r: -4 };

const UNITS = [
  { unitId: MOLE, unitRef: 'infantry:foot-platoon-rifle', side: 'player' },
  { unitId: 'dana-atlas', unitRef: 'atlas-as7-d', side: 'player' },
  { unitId: 'cal-atlas', unitRef: 'atlas-as7-d', side: 'opponent' },
] as const;

/** The store itself never changes the rules of a match, so this goes past it. */
function writeMeta(file: string, meta: IMatchMeta): void {
  const db = new Database(file);
  db.prepare(
    'UPDATE mp_matches SET meta_json = ?, status = ?, room_code = NULL WHERE match_id = ?',
  ).run(JSON.stringify(meta), meta.status, meta.matchId);
  db.close();
}

/** Opens the battle of the match, with a tunnel from where the platoon stands. */
async function openOnTunnelGround(
  dataDir: string,
  matchId: string,
  hidden: boolean,
): Promise<void> {
  installCatalogJsonReader((file) =>
    readFile(path.join('public', file), 'utf8').then(
      (text): unknown => JSON.parse(text),
      () => undefined,
    ),
  );
  const app = getSQLiteService({ path: path.join(dataDir, 'mekstation.db') });
  app.initialize();
  const matches = path.join(dataDir, 'matches.db');
  process.env.MULTIPLAYER_STORE = 'durable';
  process.env.MULTIPLAYER_DB_PATH = matches;
  const store = getDefaultMatchStore();
  try {
    const lobby = await store.getMatchMeta(matchId);
    const seats = lobby.seats!.map((seat) => ({ ...seat, ready: true }));
    writeMeta(matches, {
      ...lobby,
      status: 'active',
      roomCode: undefined,
      seats,
      unitBootstrap: UNITS,
      sideAssignments: sideAssignmentsOfSeats(seats, UNITS),
      config: {
        ...lobby.config,
        fogOfWar: hidden,
        optionalRules: [MEKSTATION_TUNNELS],
      },
    });
    const meta = await store.getMatchMeta(matchId);
    const ready = await buildMatchHostBootstrapFromMeta(meta, { diceSeed: 1 });
    const { units } = buildHostSession(ready).session.getSession().currentState;
    const home = units[MOLE]!.position;
    const hexes = new Map(ready.grid.hexes);
    // Between the two sides, higher than anything that stands.
    if (hidden)
      for (const [key, hex] of Array.from(hexes))
        if (hex.coord.r === 1) hexes.set(key, { ...hex, elevation: 9 });
    const entrances = [home, EXIT, { q: -4, r: -2 }];
    for (const { q, r } of entrances) {
      const key = coordToKey({ q, r });
      hexes.set(key, {
        ...hexes.get(key)!,
        terrain: terrainStringFromFeatures([bunkerAt(q, r)]),
      });
    }
    const host = ServerMatchHost.create(matchId, store, {
      ...(await buildMatchHostBootstrapFromMeta(meta, { diceSeed: 1 })),
      grid: {
        ...ready.grid,
        hexes,
        tunnels: [
          { id: 'north', name: 'Tunnel North', size: 'hatch', entrances },
        ],
      },
    });
    await host.whenOpeningSaved();
  } finally {
    app.close();
  }
}

const [dataDir, matchId, sight] = process.argv.slice(2);
if (!dataDir || !matchId || (sight !== 'open' && sight !== 'hidden'))
  throw new Error('Name the data folder, the match and open or hidden.');
openOnTunnelGround(dataDir, matchId, sight === 'hidden').catch((error) => {
  process.exitCode = 1;
  throw error;
});
