/**
 * A co-op start that fails or is cut short gives nobody anything: no seat, no
 * claim, no order, and no session in the way of whoever starts next. The
 * listener, the routes, the signed identities and both database files are the
 * real ones, and most faults are the databases refusing a write.
 *
 * @jest-environment node
 */
import Database from 'better-sqlite3';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { CampaignEventLog } from '@/lib/campaign/sync/campaignEventLog';
import {
  fixtureIdentity,
  seedCoopCampaign,
  vesselRequest,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { createCampaignSessionMembershipPort } from '@/lib/multiplayer/server/campaignSessionMembershipPort';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { createApiRequestHandler } from '@/lib/server/apiRequestHandler';
import * as campaignRoute from '@/pages/api/campaigns/[id]';
import * as commandsRoute from '@/pages/api/campaigns/[id]/commands';
import * as matchesRoute from '@/pages/api/multiplayer/matches';
import * as matchRoute from '@/pages/api/multiplayer/matches/[id]';
import {
  deleteCampaign,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { revokeCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  eventTypes,
  intentOf,
  storedRow,
} from './campaigns/campaignJournalEffectsFixture';
import { gate, nextTurnAsked } from './campaigns/campaignOpeningFixture';

type Identity = ReturnType<typeof fixtureIdentity>;

const CAMPAIGN = 'failed-start';
const HOSTED = { status: 409, json: { code: 'CAMPAIGN_ALREADY_HOSTED' } };

let dir: string;
let store: DurableMatchStore;
let server: Server;
let vessel: ReturnType<typeof vesselRequest>;
let owner: Identity;
let stranger: Identity;

const matchFile = () => path.join(dir, 'matches.db');
const registry = () => getCampaignHostRegistry();
const main = () => getSQLiteService().getDatabase();

function openStores(): void {
  getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
  store = new DurableMatchStore({ path: matchFile() });
  _setDefaultMatchStoreForTests(store);
}

/** What a server that stopped leaves: the two files and nothing else. */
function restart(): void {
  jest.restoreAllMocks();
  _resetCampaignHostRegistry();
  _resetDefaultMatchStore();
  store.close();
  resetSQLiteService();
  openStores();
}

/** Runs `sql` on the match file from outside the server. */
function onMatches(sql: string): void {
  const db = new Database(matchFile());
  db.exec(sql);
  db.close();
}

async function call(
  method: 'POST' | 'PUT' | 'DELETE',
  route: string,
  who: Identity,
  body?: object,
): Promise<{ status: number; json: Record<string, unknown> }> {
  _resetRateLimitBucketsForTests();
  const { port } = server.address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}/api/${route}`, {
    method,
    headers: {
      authorization: `Bearer ${who.wireToken}`,
      'content-type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  return {
    status: res.status,
    json: (res.status === 204 ? {} : await res.json()) as Record<
      string,
      unknown
    >,
  };
}

const start = (who: Identity) =>
  call('POST', 'multiplayer/matches', who, vessel);

let orders = 0;
/** An order over HTTP that spends money; its status. */
async function spend(who: Identity, amount = 1_000): Promise<number> {
  const id = `order-${(orders += 1)}`;
  const intent = intentOf(CAMPAIGN, id, 'SpendFunds', {
    amount,
    reason: 'repairs',
  });
  const body = { commandId: id, intent };
  return (await call('POST', `campaigns/${CAMPAIGN}/commands`, who, body))
    .status;
}

/** Who holds which seat, and how many forces are claimed. */
const given = () => ({
  seats: main()
    .prepare(
      'SELECT participant_id AS who, seat FROM campaign_session_participant',
    )
    .all(),
  claims: main()
    .prepare('SELECT COUNT(*) FROM campaign_session_force_claim')
    .pluck()
    .get(),
});
const NOTHING = { seats: [], claims: 0 };
const ledBy = ({ playerId }: Identity) => ({
  seats: [{ who: playerId, seat: 'gm' }],
  claims: 2,
});

/** Connects to a session as the socket server does. Whether it was let in. */
async function connect(matchId: string, who: Identity): Promise<boolean> {
  const socket = {
    readyState: 1,
    send: () => undefined,
    close: () => undefined,
    on: () => socket,
  };
  const bound = await bindCampaignSyncConnection({
    socket: socket as never,
    matchId,
    verifiedPlayerId: who.playerId,
    logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
    grantChannel: null,
    membership: createCampaignSessionMembershipPort(),
  });
  return bound !== null;
}

const sessionOf = async ({ playerId }: Identity) =>
  (await store.listMatches()).find((meta) => meta.hostPlayerId === playerId)!;

/** The host's last read of the log: it is ready, and nobody can find it. */
const lastRead = () =>
  jest.spyOn(CampaignEventLog.prototype, 'getCampaignEvents');

/** Stops a start at `lastRead` until it is let go on. */
function holdOpening() {
  const reached = gate();
  const released = gate();
  const real = CampaignEventLog.prototype.getCampaignEvents;
  lastRead().mockImplementationOnce(async function (
    this: CampaignEventLog,
    ...input
  ) {
    reached.open();
    await released.opened;
    return real.apply(this, input);
  });
  return { reached: reached.opened, release: released.open };
}

const refuseInsert = (table: string, when = '') =>
  main().exec(`CREATE TRIGGER refused BEFORE INSERT ON ${table} ${when}
    BEGIN SELECT RAISE(ABORT, 'the disk is full'); END`);

const FAULTS: Record<string, () => void> = {
  'the host cannot be opened': () => {
    lastRead().mockRejectedValueOnce(new Error('the disk is full'));
  },
  'the seat cannot be written': () =>
    refuseInsert('campaign_session_participant'),
  'the first claim cannot be written': () =>
    refuseInsert('campaign_session_force_claim'),
  'the second claim cannot be written': () =>
    refuseInsert(
      'campaign_session_force_claim',
      `WHEN EXISTS (SELECT 1 FROM campaign_session_force_claim)`,
    ),
};

const mend = () => {
  main().exec('DROP TRIGGER IF EXISTS refused');
  jest.restoreAllMocks();
};

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'coop-failed-start-'));
  resetSQLiteService();
  _resetCampaignHostRegistry();
  openStores();
  owner = fixtureIdentity();
  stranger = fixtureIdentity();
  vessel = vesselRequest(await seedCoopCampaign(CAMPAIGN));
  const handle = createApiRequestHandler({
    headers: [],
    routes: [
      ['/api/campaigns/[id]', campaignRoute],
      ['/api/campaigns/[id]/commands', commandsRoute],
      ['/api/multiplayer/matches', matchesRoute],
      ['/api/multiplayer/matches/[id]', matchRoute],
    ],
  });
  server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://127.0.0.1');
    void handle(req, res, {
      pathname: url.pathname,
      query: Object.fromEntries(url.searchParams),
    } as never);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
});

afterEach(async () => {
  jest.restoreAllMocks();
  server.closeAllConnections();
  server.close();
  _resetCampaignHostRegistry();
  _resetDefaultMatchStore();
  store.close();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe.each(Object.keys(FAULTS))('a start that fails because %s', (fault) => {
  it('leaves no seat, claim, host or right to give orders', async () => {
    const balance = storedRow(CAMPAIGN).balance;
    expect(await spend(stranger)).toBe(403);
    FAULTS[fault]();

    expect((await start(stranger)).status).toBe(500);

    mend();
    expect(given()).toEqual(NOTHING);
    expect(registry().size()).toBe(0);
    expect(await spend(stranger)).toBe(403);
    expect(storedRow(CAMPAIGN).balance).toBe(balance);
    const { matchId } = await sessionOf(stranger);
    expect(await registry().hasEnded(matchId)).toBe(true);
    // Nor once the owner hosts.
    expect((await start(owner)).status).toBe(201);
    expect(await spend(stranger)).toBe(403);
    expect(given()).toEqual(ledBy(owner));
  });

  it('keeps nobody from hosting when its end cannot be written', async () => {
    FAULTS[fault]();
    onMatches(`CREATE TRIGGER stuck BEFORE UPDATE ON mp_matches
      BEGIN SELECT RAISE(ABORT, 'the disk is full'); END`);
    expect((await start(stranger)).status).toBe(500);
    mend();
    const { matchId } = await sessionOf(stranger);
    expect(await registry().hasEnded(matchId)).toBe(false);

    // Its end still cannot be written.
    const hosted = await start(owner);
    expect(hosted.status).toBe(201);
    expect(registry().liveEntryFor(CAMPAIGN)?.matchId).toBe(
      hosted.json.matchId,
    );
    expect(await spend(stranger)).toBe(403);

    onMatches('DROP TRIGGER stuck');
    expect(await connect(matchId, stranger)).toBe(false);
    expect(registry().size()).toBe(1);
    expect(given()).toEqual(ledBy(owner));
  });
});

it('leaves nothing when the campaign is deleted during the start', async () => {
  const real = registry().register;
  jest.spyOn(registry(), 'register').mockImplementationOnce((...input) => {
    deleteCampaign(CAMPAIGN);
    return real(...input);
  });
  expect((await start(stranger)).status).toBe(500);
  expect(given()).toEqual(NOTHING);
  expect(registry().size()).toBe(0);
});

describe('a write that has the turn before a start', () => {
  /** Each is asked for while the turn is taken, the write before the start. */
  async function writeThenStart(write: () => ReturnType<typeof call>) {
    const turn = gate();
    const held = registry().inTurn(CAMPAIGN, () => turn.opened);
    let asked = nextTurnAsked();
    const writing = write();
    await Promise.race([asked, writing]);
    asked = nextTurnAsked();
    const starting = start(owner);
    await Promise.race([asked, starting]);
    turn.open();
    await held;
    return { written: await writing, started: await starting };
  }

  /** The stored campaign with its second force replaced. */
  function reorganised() {
    const stored = readCampaign(CAMPAIGN);
    if (stored.kind !== 'ok') throw new Error(stored.kind);
    const { record } = stored;
    return {
      baseVersion: record.version,
      envelope: {
        ...record,
        version: record.version + 1,
        body: {
          ...record.body,
          forces: record.body.forces.map(([id, force]) =>
            id === 'force-guest'
              ? ['force-new', { ...force, id: 'force-new' }]
              : [id, force],
          ),
        },
      },
    };
  }

  const claimed = () =>
    main()
      .prepare(
        `SELECT force_id FROM campaign_session_force_claim
          ORDER BY participant_id`,
      )
      .pluck()
      .all();

  it('is what the session opens on when it is a save', async () => {
    const { written, started } = await writeThenStart(() =>
      call('PUT', `campaigns/${CAMPAIGN}`, owner, reorganised()),
    );
    expect(written.status).toBe(200);
    expect(started.status).toBe(201);
    const state = registry().liveEntryFor(CAMPAIGN)?.host.getState();
    expect(Object.keys(state?.forceUnits ?? {}).sort()).toEqual([
      'force-host',
      'force-new',
    ]);
    expect(claimed()).toEqual(['force-host', 'force-new']);
    expect(given()).toEqual(ledBy(owner));
  });

  it('leaves nothing to open when it is a delete', async () => {
    const { written, started } = await writeThenStart(() =>
      call('DELETE', `campaigns/${CAMPAIGN}`, owner),
    );
    expect(written.status).toBe(204);
    expect(started.status).toBe(500);
    expect(given()).toEqual(NOTHING);
    expect(registry().size()).toBe(0);
    expect(readCampaign(CAMPAIGN).kind).toBe('not_found');
  });
});

it('writes nothing to the log of a campaign that is not stored', async () => {
  const campaignId = 'never-stored';
  const { coopCampaign } = vessel;
  const state = { ...coopCampaign.state, campaignId };
  vessel = { ...vessel, coopCampaign: { ...coopCampaign, campaignId, state } };
  expect((await start(owner)).status).toBe(500);
  expect(eventTypes(campaignId)).toEqual([]);
  expect(given()).toEqual(NOTHING);
});

describe.each(['before its host opens', 'before its host can be found'])(
  'a server that stops during a start, %s',
  (moment) => {
    /** Ends the server in the middle of `stranger`'s start. */
    async function cutShort(who: Identity): Promise<string> {
      const reached = gate();
      const never = new Promise<never>(() => undefined);
      if (moment === 'before its host opens')
        jest.spyOn(registry(), 'register').mockImplementationOnce(() => {
          reached.open();
          return never;
        });
      else
        lastRead().mockImplementationOnce(() => {
          reached.open();
          return never;
        });
      void start(who).catch(() => undefined);
      await reached.opened;
      restart();
      return (await sessionOf(who)).matchId;
    }

    it('leaves a session that nobody can open or give orders in', async () => {
      const matchId = await cutShort(stranger);
      expect(given()).toEqual(NOTHING);
      expect(await connect(matchId, stranger)).toBe(false);
      expect(await connect(matchId, owner)).toBe(false);
      expect(await spend(stranger)).toBe(403);
      expect(given()).toEqual(NOTHING);
      expect(registry().size()).toBe(0);
    });

    it('lets the owner host, which ends it for good', async () => {
      const matchId = await cutShort(stranger);
      expect((await start(owner)).status).toBe(201);
      expect(await registry().hasEnded(matchId)).toBe(true);
      expect(given()).toEqual(ledBy(owner));
      expect(await spend(owner)).toBe(200);
    });

    it('is not opened by the seat of an earlier session', async () => {
      const earlier = String((await start(owner)).json.matchId);
      await call('DELETE', `multiplayer/matches/${earlier}`, owner);
      const matchId = await cutShort(stranger);
      expect(await connect(matchId, stranger)).toBe(false);
      expect((await start(owner)).status).toBe(201);
      expect(await spend(stranger)).toBe(403);
    });

    it('lets the same player try again', async () => {
      await cutShort(owner);
      const again = await start(owner);
      expect(again.status).toBe(201);
      expect(await connect(String(again.json.matchId), owner)).toBe(true);
      expect(given()).toEqual(ledBy(owner));
    });
  },
);

it('shows nothing of a session before it is open, and all of it after', async () => {
  const guest = fixtureIdentity();
  const held = holdOpening();
  const starting = start(stranger);
  await held.reached;
  const { matchId } = await sessionOf(stranger);

  expect(given()).toEqual(NOTHING);
  expect(registry().liveEntryFor(CAMPAIGN)).toBeNull();
  // Whoever has the id already, the starting player included, is not let in.
  expect(await connect(matchId, guest)).toBe(false);
  expect(await connect(matchId, stranger)).toBe(false);
  expect(await spend(stranger)).toBe(403);
  expect(await start(owner)).toMatchObject(HOSTED);
  expect(await registry().hasEnded(matchId)).toBe(false);
  held.release();

  expect(await starting).toMatchObject({ status: 201, json: { matchId } });
  expect(given()).toEqual(ledBy(stranger));
  expect(registry().size()).toBe(1);
  expect(await connect(matchId, guest)).toBe(true);
  expect(await start(owner)).toMatchObject(HOSTED);
});

it('gives the seat and the claims in the step that shows the host', async () => {
  const held = holdOpening();
  const starting = start(owner);
  await held.reached;
  const seen: boolean[] = [];
  const seats = main()
    .prepare('SELECT COUNT(*) FROM campaign_session_participant')
    .pluck();
  held.release();
  let done = false;
  void starting.finally(() => (done = true));
  while (!done) {
    const seated = seats.get() !== 0;
    seen.push(seated === (registry().liveEntryFor(CAMPAIGN) !== null));
    await new Promise((resolve) => setImmediate(resolve));
  }
  expect((await starting).status).toBe(201);
  expect(seen).not.toContain(false);
});

describe('a session that did open', () => {
  it.each(['is live', 'is stored after a restart'])(
    'stays with its players when it %s',
    async (kept) => {
      const { status, json } = await start(owner);
      const matchId = String(json.matchId);
      expect(status).toBe(201);
      if (kept !== 'is live') restart();

      expect(await start(stranger)).toMatchObject(HOSTED);
      expect(given()).toEqual(ledBy(owner));
      expect(await connect(matchId, owner)).toBe(true);
      expect(registry().liveEntryFor(CAMPAIGN)?.matchId).toBe(matchId);
      expect(await registry().hasEnded(matchId)).toBe(false);
    },
  );

  it('stays open when its game master has lost the seat since', async () => {
    const matchId = String((await start(owner)).json.matchId);
    revokeCampaignSessionParticipant({
      campaignId: CAMPAIGN,
      sessionId: matchId,
      participantId: owner.playerId,
      revokedAt: new Date().toISOString(),
    });
    restart();
    expect(await start(stranger)).toMatchObject(HOSTED);
    expect((await registry().getOrCreate(matchId))?.matchId).toBe(matchId);
  });

  it('stays open when an older version stored it, with or without seats', async () => {
    const matchId = String((await start(owner)).json.matchId);
    onMatches(`UPDATE mp_matches
      SET meta_json = json_remove(meta_json, '$.coopOpensWithSeat')`);
    main().exec('DELETE FROM campaign_session_participant');
    restart();
    expect(await start(stranger)).toMatchObject(HOSTED);
    expect(await connect(matchId, owner)).toBe(true);
  });

  it('is ended by its own host, who can then host again', async () => {
    const matchId = String((await start(owner)).json.matchId);
    const ended = await call('DELETE', `multiplayer/matches/${matchId}`, owner);
    expect(ended.status).toBe(200);
    expect((await start(owner)).status).toBe(201);
    expect(await connect(matchId, owner)).toBe(false);
  });
});
