/**
 * The journal mirror must represent a real match launch. A launch log holds
 * `undefined` properties; the mirror drops them as the store's JSON round trip
 * does, and still refuses, typed, any other value the journal cannot hold.
 * Real temp-file SQLite, opened as production opens it.
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { EventJournalCanonicalizationError } from '@/lib/events/journal/EventJournalCanonicalizer';
import {
  _resetJournalMirrorFailuresForTests,
  _setCombatJournalAuthorityModeForTests,
  getJournalMirrorFailureCount,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';

import { DurableMatchStore } from '../DurableMatchStore';
import { storeExpectedRevision } from '../matchCommitJournalHead';
import { mirrorMatchBatchToJournal } from '../MatchStreamJournalMirror';
import {
  buildMatchHostBootstrapFromMeta,
  DEFAULT_SERVER_RANDOM_SEED,
} from '../matchUnitBootstrap';
import {
  atlasDuelMeta,
  persistCustomAtlas,
} from './customAtlasDuel.test-helpers';

const MATCH_ID = 'match-launch-mirror';

/** The production launch log: the events a real `InteractiveSession`
 * emits at construction, through the production bootstrap builder. */
async function launchEvents(): Promise<readonly IGameEvent[]> {
  const bootstrap = await buildMatchHostBootstrapFromMeta(
    atlasDuelMeta(MATCH_ID, 'launch', unitRef),
  );
  const session = new InteractiveSession(
    bootstrap.mapRadius,
    bootstrap.turnLimit,
    bootstrap.random,
    bootstrap.grid,
    bootstrap.playerUnits,
    bootstrap.opponentUnits,
    bootstrap.gameUnits,
  );
  return session.getSession().events;
}

/** Every own-enumerable path in `value` whose value is `undefined`. */
function undefinedPaths(value: unknown, prefix = ''): readonly string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      undefinedPaths(item, `${prefix}[${index}]`),
    );
  }
  if (value === null || typeof value !== 'object') return [];
  return Object.keys(value).flatMap((key) => {
    const child = (value as Record<string, unknown>)[key];
    const here = prefix === '' ? key : `${prefix}.${key}`;
    return child === undefined ? [here] : undefinedPaths(child, here);
  });
}

let sqliteDir = '';
let campaignPath = '';
let unitRef = '';
let store: DurableMatchStore | undefined;

function primary(): Database.Database {
  return getSQLiteService().getDatabase();
}

function mirroredPayloads(): readonly { matchEvent: IGameEvent }[] {
  const db = new Database(campaignPath, { fileMustExist: true });
  try {
    const rows = db
      .prepare(
        `SELECT payload_json AS payloadJson
           FROM event_journal_events
          WHERE stream_type = 'match' AND stream_id = ?
          ORDER BY commit_position`,
      )
      .all(MATCH_ID) as readonly { payloadJson: string }[];
    return rows.map(
      (row) => JSON.parse(row.payloadJson) as { matchEvent: IGameEvent },
    );
  } finally {
    db.close();
  }
}

beforeEach(async () => {
  sqliteDir = await mkdtemp(path.join(tmpdir(), 'match-launch-mirror-'));
  campaignPath = path.join(sqliteDir, 'mekstation.db');
  resetSQLiteService();
  resetUnitRepository();
  getSQLiteService({ path: campaignPath }).initialize();
  _setCombatJournalAuthorityModeForTests('enabled');
  _resetJournalMirrorFailuresForTests();
  unitRef = persistCustomAtlas(
    'AS7-LAUNCH-MIRROR',
    'Launch Mirror',
    'launch mirror fixture',
  );
  store = new DurableMatchStore({
    path: path.join(sqliteDir, 'multiplayer-matches.db'),
    capabilityDb: primary,
  });
  await store.createMatch(atlasDuelMeta(MATCH_ID, 'launch', unitRef));
});

afterEach(async () => {
  _setCombatJournalAuthorityModeForTests(null);
  _resetJournalMirrorFailuresForTests();
  store?.close();
  store = undefined;
  resetUnitRepository();
  resetSQLiteService();
  await rm(sqliteDir, { recursive: true, force: true });
});

describe('the mirror can represent a real match launch', () => {
  it('the launch log really does carry explicitly-undefined properties', async () => {
    // The fixture guard: if a later change stops emitting these, the
    // rows below would pass for a reason that has nothing to do with
    // the defect they exist to pin.
    const events = await launchEvents();
    expect(events[0].payload).toMatchObject({
      replayFidelityVersion: 3,
      config: { seed: DEFAULT_SERVER_RANDOM_SEED },
    });
    expect(undefinedPaths(events)).toEqual(['[0].actorId', '[1].actorId']);
  });

  it('still normalizes the nested undefined fields of an older opening', async () => {
    const [opening, ...tail] = await launchEvents();
    const {
      config: { houseRules: _rules, ...config },
      units,
    } = opening.payload as IGameCreatedPayload;
    const historical = historicalBattleOpening(
      opening.gameId,
      { ...config, seed: undefined },
      units.map((unit) => ({
        ...unit,
        movementMode: undefined,
        initiativeEquipment: undefined,
        c3Equipment: undefined,
      })),
    );
    const events = [historical, ...tail];
    const paths = undefinedPaths(events);
    expect(paths).toContain('[0].actorId');
    expect(paths).toContain('[0].payload.config.seed');
    expect(
      paths.filter((entry) => entry.endsWith('.movementMode')),
    ).toHaveLength(2);
    expect(paths.length).toBeGreaterThanOrEqual(9);
    await mirrorMatchBatchToJournal(primary(), {
      matchId: MATCH_ID,
      commandId: `create:${MATCH_ID}`,
      actorId: 'p1',
      expected: storeExpectedRevision(0),
      events,
    });
    expect(mirroredPayloads().map((row) => row.matchEvent)).toEqual(
      JSON.parse(JSON.stringify(events)),
    );
  });

  it('mirrors the event in exactly the form the store persists', async () => {
    const events = await launchEvents();

    const mirrored = await mirrorMatchBatchToJournal(primary(), {
      matchId: MATCH_ID,
      commandId: `create:${MATCH_ID}`,
      actorId: 'p1',
      expected: storeExpectedRevision(0),
      events,
    });
    expect(mirrored).toEqual({ kind: 'mirrored' });

    // `DurableMatchStore` writes `JSON.stringify(event)` and reads it
    // back with `JSON.parse`, so this IS the store's durable form. The
    // digest is taken over the same material, which is what lets a
    // journal head and a store-derived head describe one history.
    expect(mirroredPayloads().map((payload) => payload.matchEvent)).toEqual(
      events.map((event) => JSON.parse(JSON.stringify(event)) as IGameEvent),
    );
  });

  it('keeps the mirror failure count at zero for a committed launch batch', async () => {
    const events = await launchEvents();

    const committed = await store!.appendCommandBatch!(MATCH_ID, {
      commandId: `create:${MATCH_ID}`,
      actorId: 'p1',
      expectedRevision: 0,
      events,
      expectedPostStateDigest: 'launch-digest',
    });

    expect(committed.kind).toBe('committed');
    // A refused mirror does not fail this command, it is only counted.
    expect(getJournalMirrorFailureCount()).toBe(0);
  });

  it('still refuses a genuinely non-representable value, typed', async () => {
    const [first, ...rest] = await launchEvents();
    // A FUNCTION, deliberately: `JSON.stringify` drops it in silence
    // exactly as it drops an undefined, so any fix that round-trips the
    // batch through JSON would smuggle this one through instead of
    // refusing it. Dropping only `undefined` keeps the refusal.
    const poisoned = {
      ...first,
      payload: { ...(first.payload as object), corrupt: () => 1 },
    } as unknown as IGameEvent;

    await expect(
      mirrorMatchBatchToJournal(primary(), {
        matchId: MATCH_ID,
        commandId: `create:${MATCH_ID}`,
        actorId: 'p1',
        expected: storeExpectedRevision(0),
        events: [poisoned, ...rest],
      }),
    ).rejects.toThrow(EventJournalCanonicalizationError);
    expect(mirroredPayloads()).toHaveLength(0);
  });
});
