import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { campaignRepairInfo } from '@/lib/campaign/authority/campaignRepair';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import {
  JournalCampaignEventStore,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import campaignRoute from '@/pages/api/campaigns/[id]';
import {
  deleteCampaign,
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { type CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { executeSoloCampaignCommand } from '../campaignCommandPipeline';
import { createSoloCampaign, readSoloRules } from '../soloCampaign';

const base = { baseId: 'mekstation', baseVersion: 1 } as const;
const off = { ...base, overrides: { rangedPenaltyPerWound: 0 } } as const;
function draft(id: string) {
  const campaign = buildPopulatedCampaign();
  return buildSerializedCampaign(
    { ...campaign, id, forces: new Map() },
    'user-named-device',
    0,
  );
}

let directory: string;
const database = () => getSQLiteService().getDatabase();
function reopen() {
  resetSQLiteService();
  getSQLiteService({ path: join(directory, 'source.db') }).initialize();
}
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'mekstation-solo-'));
  reopen();
});
afterEach(() => {
  resetSQLiteService();
  rmSync(directory, { recursive: true, force: true });
});

function record(id: string) {
  const stored = readCampaign(id);
  if (stored.kind !== 'ok') throw new Error(stored.kind);
  return stored.record;
}

async function put(id: string, selection?: CampaignHouseRules) {
  const envelope = record(id);
  const { houseRules: _ignored, ...rest } = envelope.body;
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id },
    body: {
      baseVersion: envelope.version,
      envelope: {
        ...envelope,
        body: {
          ...rest,
          name: 'An unrelated save',
          ...(selection && { houseRules: selection }),
        },
      },
    },
  });
  await campaignRoute(req, res);
  expect(res._getStatusCode()).toBe(200);
}

describe.each(['snapshot', 'journal'] as const)('%s solo authority', (mode) => {
  const id = 'company-1';
  function prepare() {
    const access = createSoloCampaign(draft(id), mode);
    const { head, rules } = readSoloRules(access);
    const edit = {
      kind: 'SetHouseRules',
      commandId: 'edit-1',
      expected: head,
      selection: off,
    };
    return { access, edit, rules };
  }

  it('uses the source owner, exact head and atomic receipt across ordinary PUTs, stale tabs and restart', async () => {
    const { access, edit, rules } = prepare();
    expect(rules.recorded.values).toEqual({
      rangedPenaltyPerWound: 1,
      hullDownCover: 'replace',
    });
    expect(JSON.stringify(record(id))).not.toContain(access.credential);
    const receipt = executeSoloCampaignCommand(access, edit);
    expect(receipt.selection).toEqual({ ...off, revision: 2 });
    const review = readSoloRules(access);
    expect(review.rules.digest).not.toBe(rules.digest);
    await put(id);
    await put(id, {
      ...base,
      revision: 85,
      overrides: { hullDownCover: 'stack' },
    });
    reopen();
    expect(readSoloRules(access).rules).toEqual(review.rules);
    expect(record(id).body).toMatchObject({
      houseRules: receipt.selection,
      name: 'An unrelated save',
    });
    const afterSave = readSoloRules(access);
    expect(afterSave.head).not.toEqual(receipt.head);
    expect(executeSoloCampaignCommand(access, edit)).toEqual(receipt);
    const reset = { ...edit, selection: { ...base, overrides: {} } };
    expect(() => executeSoloCampaignCommand(access, reset)).toThrow(/reused/);
    expect(() =>
      executeSoloCampaignCommand(access, { ...reset, commandId: 'stale' }),
    ).toThrow(
      expect.objectContaining({
        saved: receipt.selection,
        proposed: { ...base, overrides: {} },
      }),
    );
    expect(readSoloRules(access)).toEqual(afterSave);
    const next = executeSoloCampaignCommand(access, {
      ...reset,
      commandId: 'next',
      expected: afterSave.head,
    });
    expect(next.selection).toEqual({ ...base, revision: 3, overrides: {} });
    expect(readSoloRules(access).rules.digest).toEqual(rules.digest);
    expect(executeSoloCampaignCommand(access, edit)).toEqual(receipt);
    expect(readSoloRules(access).rules.selection).toEqual(next.selection);
  });

  it('refuses another campaign, device claims, revocation, invalid edits and shared history even for retries', () => {
    const { access, edit } = prepare();
    const other = createSoloCampaign(draft('other'), mode);
    expect(() => createSoloCampaign(draft(id), mode)).toThrow();
    expect(() =>
      executeSoloCampaignCommand(access, {
        ...edit,
        selection: { ...base, overrides: { rangedPenaltyPerWound: '0' } },
      }),
    ).toThrow(/rangedPenaltyPerWound/);
    expect(() =>
      executeSoloCampaignCommand(access, { ...edit, commandId: '  ' }),
    ).toThrow();
    const before = readSoloRules(access);
    for (const credential of [other.credential, 'user-named-device', id, '']) {
      expect(() =>
        executeSoloCampaignCommand({ ...access, credential }, edit),
      ).toThrow(/owner/);
    }
    expect(readSoloRules(access)).toEqual(before);
    executeSoloCampaignCommand(access, edit);
    const stored = record(id);
    database()
      .prepare(
        "INSERT INTO campaign_session_participant VALUES (?, 'gone', 'former', 'gm', 'yesterday', 'today')",
      )
      .run(id);
    expect(() => executeSoloCampaignCommand(access, edit)).toThrow(/shared/i);
    expect(() =>
      executeSoloCampaignCommand({ ...access, credential: 'former' }, edit),
    ).toThrow();
    expect(record(id)).toEqual(stored);
  });

  it('rolls back the selection, journal and receipt when the final receipt write fails', () => {
    const { access, edit } = prepare();
    const before = readSoloRules(access);
    database().exec(
      "CREATE TRIGGER fail_receipt BEFORE INSERT ON solo_rule_receipts BEGIN SELECT RAISE(ABORT,'receipt failure'); END",
    );
    expect(() => executeSoloCampaignCommand(access, edit)).toThrow(
      'receipt failure',
    );
    expect(readSoloRules(access)).toEqual(before);
    database().exec('DROP TRIGGER fail_receipt');
    expect(executeSoloCampaignCommand(access, edit).selection.revision).toBe(2);
  });

  it('refuses its owner once the saved campaign is a copy of another host', () => {
    const { access, edit } = prepare();
    const source = record(id);
    const setAuthority = (authority: unknown) =>
      database()
        .prepare('UPDATE campaigns SET payload=? WHERE id=?')
        .run(JSON.stringify({ ...source, authority }), id);
    // Complete, so it reads as a real replica and reaches the source check.
    setAuthority({
      role: 'replica',
      sourceInstanceId: 'another-host',
      grantId: 'grant-1',
      scopes: ['campaign'],
    });
    const copy = record(id);
    expect(copy.authority.role).toBe('replica');
    const refusal = 'Unresolved solo campaign authority';
    expect(() => readSoloRules(access)).toThrow(refusal);
    expect(() => executeSoloCampaignCommand(access, edit)).toThrow(refusal);
    expect(record(id)).toEqual(copy);

    // Nothing but the role stood in the way.
    setAuthority(source.authority);
    expect(executeSoloCampaignCommand(access, edit).selection).toEqual({
      ...off,
      revision: 2,
    });
  });

  it('refuses a corrupt authority marker and a missing credential binding', () => {
    const { access, edit } = prepare();
    database()
      .prepare(
        "INSERT OR REPLACE INTO campaign_authority_migration (campaign_id,payload) VALUES (?, 'broken')",
      )
      .run(id);
    expect(() => executeSoloCampaignCommand(access, edit)).toThrow(/authority/);
    database()
      .prepare('DELETE FROM solo_campaign_owners WHERE campaign_id=?')
      .run(id);
    expect(() => readSoloRules(access)).toThrow(/owner/);
  });

  it('keeps the owner on a save with recursive triggers and revokes it on actual deletion', async () => {
    database().pragma('recursive_triggers = ON');
    const { access, edit } = prepare();
    executeSoloCampaignCommand(access, edit);
    await put(id);
    expect(readSoloRules(access).rules.selection.revision).toBe(2);
    expect(deleteCampaign(id).kind).toBe('ok');
    // The original owner, receipts and matches must not transfer to a new campaign.
    expect(() => createSoloCampaign(draft(id), mode)).toThrow(
      /previously used/i,
    );
    expect(saveCampaign(draft(id), 0).kind).toBe('ok');
    expect(() => executeSoloCampaignCommand(access, edit)).toThrow(/owner/);
  });
});

it('replays the selection from verified journal events even when the cached value differs', async () => {
  const access = createSoloCampaign(draft('journal-only'), 'journal');
  const { head } = readSoloRules(access);
  const receipt = executeSoloCampaignCommand(access, {
    kind: 'SetHouseRules',
    commandId: 'one',
    expected: head,
    selection: off,
  });
  const events = await new JournalCampaignEventStore(
    new SQLiteEventJournal<ICampaignJournalEnvelope>(database()),
  ).getEvents(access.campaignId, 0);
  expect(replayCampaignEvents(access.campaignId, events).houseRules).toEqual(
    receipt.selection,
  );
  expect(
    database()
      .prepare(
        'SELECT DISTINCT event_version AS version FROM event_journal_events WHERE stream_id=?',
      )
      .all(access.campaignId),
  ).toEqual([{ version: 2 }]);
  expect(JSON.stringify(events)).not.toContain(access.credential);
  database()
    .prepare(
      "UPDATE campaigns SET payload=json_remove(payload,'$.body.houseRules') WHERE id=?",
    )
    .run(access.campaignId);
  reopen();
  expect(readSoloRules(access).rules.selection).toEqual(receipt.selection);
  await put(access.campaignId);
  expect(record(access.campaignId).body.houseRules).toEqual(receipt.selection);
});

it('refuses corrupted journal evidence before a rule read, retry or checkpoint', async () => {
  const access = createSoloCampaign(draft('integrity'), 'journal');
  const edit = {
    kind: 'SetHouseRules',
    commandId: 'one',
    expected: readSoloRules(access).head,
    selection: off,
  };
  executeSoloCampaignCommand(access, edit);
  database()
    .exec(`INSERT INTO event_journal_entity_refs(event_id,commit_position,entity_type,entity_id,role)
    SELECT event_id,commit_position,'unit','extra','observer' FROM event_journal_events WHERE stream_id='integrity' AND stream_revision=1`);
  expect(() => readSoloRules(access)).toThrow(/digest/);
  expect(() => executeSoloCampaignCommand(access, edit)).toThrow(/digest/);
  const before = record(access.campaignId);
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id: access.campaignId },
    body: { baseVersion: before.version, envelope: before },
  });
  await campaignRoute(req, res);
  expect(res._getStatusCode()).toBe(409);
  expect(res._getJSONData()).toMatchObject({ kind: 'blocked' });
  expect(record(access.campaignId)).toEqual(before);
});

it('preserves an unreadable solo snapshot instead of repairing it from an ordinary PUT without its rules', async () => {
  const id = 'unreadable';
  createSoloCampaign(draft(id), 'snapshot', off);
  const before = record(id);
  database()
    .prepare("UPDATE campaigns SET payload='broken' WHERE id=?")
    .run(id);
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id },
    body: { baseVersion: before.version, envelope: draft(id) },
  });
  await campaignRoute(req, res);
  expect(res._getStatusCode()).toBe(409);
  expect(res._getJSONData()).toMatchObject({
    kind: 'blocked',
    reason: 'record-damaged',
  });
  // Nor is it repaired as a campaign that is not Solo.
  expect(await campaignRepairInfo(id)).toBeNull();
  expect(
    database()
      .prepare('SELECT payload, version FROM campaigns WHERE id=?')
      .get(id),
  ).toEqual({ payload: 'broken', version: before.version });
});

it('reports a competing rules edit separately from an unrelated stale journal head', async () => {
  const id = 'two-editors';
  const access = createSoloCampaign(draft(id), 'journal');
  const command = {
    kind: 'SetHouseRules',
    commandId: 'editor-a',
    selection: off,
    expected: readSoloRules(access).head,
  };
  const applied = executeSoloCampaignCommand(access, command);
  const other = {
    ...command,
    commandId: 'editor-b',
    selection: { ...base, overrides: { hullDownCover: 'stack' } },
  };
  expect(() => executeSoloCampaignCommand(access, other)).toThrow(
    expect.objectContaining({
      saved: applied.selection,
      proposed: other.selection,
      conflictingFields: ['houseRules'],
      current: applied.head,
    }),
  );
  await put(id);
  const current = readSoloRules(access).head;
  expect(() =>
    executeSoloCampaignCommand(access, { ...other, expected: applied.head }),
  ).toThrow(
    expect.objectContaining({
      saved: applied.selection,
      proposed: other.selection,
      conflictingFields: [],
      current,
    }),
  );
  expect(readSoloRules(access).head).toEqual(current);
  expect(
    database()
      .prepare(
        'SELECT COUNT(*) AS count FROM solo_rule_receipts WHERE command_id=?',
      )
      .get(other.commandId),
  ).toEqual({ count: 0 });
});
