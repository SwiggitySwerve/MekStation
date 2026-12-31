/**
 * What writes a campaign without a session, while a host of it opens: going
 * back to the backup, the first shared log and a battle correction. The host
 * reads the log before these routes can find it, so each must either be in
 * what the host read or change nothing. Real SQLite on a temp file, the live
 * routes and the shared registry.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body } from 'node-mocks-http';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { _resetCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import correctionHandler from '@/pages/api/campaigns/[id]/battle-corrections';
import sharedLogHandler from '@/pages/api/campaigns/[id]/shared-log';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotService } from '@/services/pilots';
import { GameSide } from '@/types/gameplay';
import { PilotType } from '@/types/pilot';

import { campaignBattleFixture } from './campaignBattleFixture';
import {
  callId,
  eventTypes,
  intentOf,
  replayed,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import {
  hostOpensDuring,
  openHost,
  WAITED,
  whileHostFinishes,
  whileHostOpens,
} from './campaignOpeningFixture';

let mockJournal = true;
jest.mock('@/lib/campaign/sync/campaignJournalAuthorityEnabled', () => ({
  isCampaignJournalAuthorityEnabled: () => mockJournal,
}));

const ID = 'writers-opening';
let pilotId: string;

const record = (): SerializedCampaign => {
  const read = readCampaign(ID);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
};
async function put(body: SerializedCampaign['body']): Promise<void> {
  const now = readCampaign(ID);
  const envelope = now.kind === 'ok' ? now.record : first();
  const baseVersion = now.kind === 'ok' ? now.record.version : 0;
  const saved = await callId('PUT', ID, {
    envelope: { ...envelope, body },
    baseVersion,
  });
  expect(saved).toMatchObject({ status: 200 });
}
const { first, lostBattle, count } = campaignBattleFixture(
  ID,
  () => pilotId,
  record,
  put,
);

async function post(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
  body: Body,
) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    query: { id: ID },
    body,
  });
  await handler(req, res);
  return {
    status: res._getStatusCode(),
    json: res._getJSONData() as { error?: string; backup?: object | null },
  };
}
const addLog = () => post(sharedLogHandler, { action: 'add' });
const backups = (): string[] => {
  const folder = path.join(
    path.dirname(getSQLiteService().getDatabase().name),
    'campaign-backups',
  );
  return existsSync(folder) ? readdirSync(folder) : [];
};

const dateAfter = (days: number): string =>
  addCampaignDays(new Date(first().body.currentDate), days).toISOString();

/** The host's own next day is stored as `days` after the first save. */
async function expectNextDay(
  { host }: ICampaignHostRegistryEntry,
  days: number,
): Promise<void> {
  expect(host.getState()).toEqual(await replayed(ID));
  const advanced = await host.applyHostIntent(
    intentOf(ID, 'own-day', 'AdvanceDay', {}),
  );
  expect(advanced.ok).toBe(true);
  expect((await replayed(ID)).day).toBe(host.getState().day);
  expect(storedRow(ID).currentDate).toBe(dateAfter(days));
}

useTempCampaignDatabase('writers-opening-');
beforeEach(() => {
  mockJournal = true;
  pilotId = getPilotService().createPilot({
    identity: { name: 'Natasha' },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  }).id!;
});
afterEach(() => _resetCampaignHostRegistry());

/** An old campaign with a backup, and one that lost a battle; a week later. */
const GOING_BACK = [
  {
    name: 'going back to the backup',
    refusal: 409,
    prepare: async () => {
      mockJournal = false;
      await put(first().body);
      mockJournal = true;
      expect((await addLog()).json.backup).not.toBeNull();
    },
    goBack: () =>
      post(sharedLogHandler, {
        action: 'restore',
        baseVersion: record().version,
      }),
  },
  {
    name: 'correcting a battle',
    refusal: 422,
    prepare: async () => {
      await put(first().body);
      await count(lostBattle('battle-1'));
    },
    goBack: () =>
      post(correctionHandler, {
        matchId: 'battle-1',
        baseVersion: record().version,
        reason: 'The last volley missed.',
        correction: { winner: GameSide.Player },
      }),
  },
];

describe.each(GOING_BACK)('$name', ({ prepare, goBack, refusal }) => {
  beforeEach(async () => {
    await prepare();
    await put({ ...record().body, currentDate: dateAfter(7) });
  });

  it('is refused when a host came first, and changes nothing', async () => {
    const [before, events] = [record(), eventTypes(ID)];
    const { entry, answer } = await whileHostOpens(ID, goBack);

    expect(answer.status).toBe(refusal);
    expect(answer.json.error).toContain('co-op session');
    expect(record()).toEqual(before);
    expect(eventTypes(ID)).toEqual(events);
    await expectNextDay(entry, 8);
  });

  it('is what the host goes on from when it came first', async () => {
    const { entry, answer } = await hostOpensDuring(ID, goBack);

    expect(answer.status).toBe(200);
    expect(storedRow(ID).currentDate).toBe(dateAfter(0));
    await expectNextDay(entry, 1);
  });

  it('waits for the last day of a host that was let go of, and keeps it', async () => {
    const { answer, ...order } = await whileHostFinishes(ID, goBack);

    expect(order).toEqual(WAITED);
    expect(answer.status).toBe(409);
    expect(answer.json.error).toContain('The campaign has changed since');
    expect(storedRow(ID).currentDate).toBe(dateAfter(8));
    await expectNextDay(await openHost(ID), 9);
  });
});

describe('the first shared log', () => {
  beforeEach(async () => {
    mockJournal = false;
    await put(first().body);
    mockJournal = true;
  });

  it('is not added when a host came first', async () => {
    const before = record();
    const { entry, answer } = await whileHostOpens(ID, addLog);

    expect(answer).toEqual({ status: 200, json: { backup: null } });
    expect(backups()).toEqual([]);
    expect(readCampaignMigrationMarker(ID).kind).toBe('not_found');
    expect(record()).toEqual(before);
    // The host's own opening entry, and no second start of the log.
    expect(eventTypes(ID)).toEqual(['CampaignSnapshotPublished']);
    expect(entry.host.getState()).toEqual(await replayed(ID));
  });

  it('is the one the host opens on when it came first', async () => {
    const { entry, answer } = await hostOpensDuring(ID, addLog);

    expect(answer.json.backup).not.toBeNull();
    expect(backups()).toHaveLength(1);
    expect(readCampaignMigrationMarker(ID).kind).toBe('ok');
    expect(eventTypes(ID)).toEqual(['CampaignSnapshotPublished']);
    await expectNextDay(entry, 1);
  });

  it('is not added over the last day of a host that was let go of', async () => {
    const before = record();
    const { answer, ...order } = await whileHostFinishes(ID, addLog);

    expect(order).toEqual(WAITED);
    expect(answer).toEqual({ status: 200, json: { backup: null } });
    expect(backups()).toEqual([]);
    expect(readCampaignMigrationMarker(ID).kind).toBe('not_found');
    // The save never got that day, so a log from the save would drop it.
    expect(record()).toEqual(before);
    expect(eventTypes(ID)).toEqual([
      'CampaignSnapshotPublished',
      'CampaignDayAdvanced',
    ]);
  });
});
