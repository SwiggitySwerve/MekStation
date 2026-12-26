import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { IRefitOrder } from '@/types/campaign/Refit';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import {
  getVersionRepository,
  resetVersionRepository,
} from '@/services/units/VersionRepository';
import { RefitClass } from '@/types/campaign/Refit';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import {
  deleteCampaign,
  readCampaign,
  saveCampaign,
} from '../CampaignPersistenceService';
import { readCampaignUnitConstruction } from '../CampaignUnitConstructionStore';
import { readAssignedDesign } from '../readAssignedDesign';

const campaignId = 'assigned-copy';
const now = '2026-12-12T00:00:00.000Z';
const db = () => getSQLiteService().getDatabase();
const assigned = (id: string) =>
  readCampaignUnitConstruction(db(), campaignId, id);

function unit(
  unitId: string,
  unitRef = atlas.id,
  sourceVersion = 1,
): IRosterUnitProjection {
  return {
    unitId,
    unitRef,
    sourceVersion,
    unitSource: unitRef.startsWith('custom-') ? 'custom' : 'canonical',
    unitName: 'Assigned Atlas',
    chassisVariant: 'Atlas',
    readiness: 'Ready',
  };
}

function envelope(...units: IRosterUnitProjection[]) {
  return buildSerializedCampaign(
    { ...buildPopulatedCampaign(), id: campaignId, forces: new Map() },
    'device',
    0,
    {
      campaignId,
      units,
      pilots: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    },
  );
}

beforeEach(() => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:', maxVersionHistory: 50 }).initialize();
});
afterEach(() => {
  jest.restoreAllMocks();
  resetUnitRepository();
  resetVersionRepository();
  resetSQLiteService();
});

it('keeps each copy at its own assignment through library pruning and deletion', () => {
  const library = getUnitRepository();
  const create = library.create({
    chassis: 'Atlas',
    variant: 'Archive',
    data: { ...atlas, id: 'editor-tab' },
  });
  if (!create.success || !create.data) throw new Error('create failed');
  const id = create.data.id;
  const first = unit('first', id);
  const second = unit('second', id, 2);
  const revision = (n: number) => ({ ...atlas, tonnage: n, id: 'editor-tab' });
  expect(library.update(id, { data: revision(95) }).success).toBe(true);
  const record = saveCampaign(envelope(first, second), 0);
  expect(record.kind).toBe('ok');
  expect(record).not.toHaveProperty(
    'record.body.rosterProjection.units.0.data',
  );
  for (let version = 3; version <= 52; version++) {
    expect(library.update(id, { data: revision(90) }).success).toBe(true);
  }
  expect(getVersionRepository().getVersion(id, 1)).toBeNull();
  expect(library.delete(id).success).toBe(true);
  expect(saveCampaign(envelope(second, first), 1).kind).toBe('ok');
  expect(JSON.parse(assigned('first')!.data)).toMatchObject({
    id,
    tonnage: 100,
  });
  expect(JSON.parse(assigned('second')!.data)).toMatchObject({
    id,
    tonnage: 95,
  });
  expect(readAssignedDesign(campaignId, first)).toMatchObject({
    kind: 'bound',
    unitSource: 'custom',
    design: { id, tonnage: 100 },
  });
  expect(readAssignedDesign(campaignId, second, db())).toMatchObject({
    kind: 'bound',
    unitSource: 'custom',
    design: { id, tonnage: 95 },
  });
  for (const mismatch of [
    { ...first, sourceVersion: 2 },
    { ...first, sourceVersion: undefined },
    { ...first, unitRef: 'custom-other' },
    { ...first, unitSource: 'canonical' as const },
  ])
    expect(readAssignedDesign(campaignId, mismatch).kind).toBe('refused');
  expect(deleteCampaign(campaignId).kind).toBe('ok');
  expect(assigned('first')).toBeNull();
});

it('freezes each built-in at enrollment and ignores client-supplied construction', async () => {
  const first = { ...unit('a'), tonnage: 17 };
  const server = getNodeCanonicalUnitService();
  const original = server.getByIdSync(atlas.id);
  if (!original) throw new Error('Missing Atlas');
  const read = jest.spyOn(server, 'getByIdSync').mockReturnValue(original);
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db(),
    () => now,
  );
  const write = (baseVersion: number, ...units: IRosterUnitProjection[]) =>
    saveCampaignRecordThroughJournal(journal, {
      purpose: baseVersion ? 'checkpoint' : 'genesis',
      hostInstanceId: getOrCreateHostInstanceId(),
      occurredAt: now,
      envelope: envelope(...units),
      baseVersion,
    });
  expect((await write(0, first)).kind).toBe('ok');
  read.mockReturnValue({ ...original, tonnage: 95 });
  expect((await write(1, unit('b'), first)).kind).toBe('ok');
  expect(JSON.parse(assigned('a')!.data).tonnage).toBe(100);
  expect(JSON.parse(assigned('b')!.data).tonnage).toBe(95);
  expect(assigned('a')?.sourceVersion).toBeUndefined();
  read.mockReturnValue(null);
  expect(readAssignedDesign(campaignId, first)).toMatchObject({
    kind: 'bound',
    unitSource: 'canonical',
    design: { id: atlas.id, tonnage: 100 },
    digest: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(readAssignedDesign(campaignId, unit('b'))).toMatchObject({
    kind: 'bound',
    design: { tonnage: 95 },
  });
  expect(read).toHaveBeenCalledTimes(2);
});

it('gives a unit its refit design through the journal, and only with a finished order', async () => {
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'Refit',
    data: { ...atlas, id: 'editor-tab', tonnage: 95 },
  });
  if (!created.success || !created.data) throw new Error('create failed');
  const refitted = unit('a', created.data.id);
  const order: IRefitOrder = {
    id: 'refit-a',
    unitId: 'a',
    targetConfiguration: STANDARD_50_TON_CONFIGURATION,
    targetDesign: {
      unitRef: created.data.id,
      sourceVersion: 1,
      chassis: 'Atlas',
      variant: 'Refit',
      limits: {
        unitId: 'a',
        maxArmorPerLocation: {},
        maxStructurePerLocation: {},
        maxAmmoPerBin: {},
      },
    },
    refitClass: RefitClass.EquipmentSwap,
    estimatedCost: 0,
    estimatedHours: 8,
    hoursCompleted: 0,
    status: 'in-progress',
    createdAt: now,
  };
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db(),
    () => now,
  );
  const write = (
    baseVersion: number,
    entry: IRosterUnitProjection,
    status: IRefitOrder['status'],
  ) => {
    const record = envelope(entry);
    return saveCampaignRecordThroughJournal(journal, {
      purpose: baseVersion ? 'checkpoint' : 'genesis',
      hostInstanceId: getOrCreateHostInstanceId(),
      occurredAt: now,
      envelope: {
        ...record,
        body: { ...record.body, refitOrders: [{ ...order, status }] },
      },
      baseVersion,
    });
  };
  expect((await write(0, unit('a'), 'in-progress')).kind).toBe('ok');
  expect(assigned('refit:refit-a')?.unitRef).toBe(created.data.id);
  await expect(write(1, refitted, 'in-progress')).rejects.toThrow(
    /cannot change its assigned design/,
  );
  await expect(write(1, refitted, 'cancelled')).rejects.toThrow(
    /cannot change its assigned design/,
  );
  expect((await write(1, refitted, 'completed')).kind).toBe('ok');
  expect(JSON.parse(assigned('a')!.data).tonnage).toBe(95);
  expect(assigned('refit:refit-a')).toBeNull();
  expect((await write(2, refitted, 'completed')).kind).toBe('ok');
});

it('refuses missing or mismatched copies without a lookup of the current design', () => {
  const first = unit('a');
  expect(saveCampaign(envelope(first), 0).kind).toBe('ok');
  expect(readAssignedDesign(campaignId, unit('a', 'locust-lct-1l')).kind).toBe(
    'refused',
  );
  db()
    .prepare('DELETE FROM campaign_unit_construction WHERE campaign_id = ?')
    .run(campaignId);
  expect(readAssignedDesign(campaignId, first).kind).toBe('refused');
  expect(readAssignedDesign(campaignId, unit('legacy'))).toEqual({
    kind: 'unbound',
  });
});

it('refuses a changed reference and rolls back the preceding enrollment', () => {
  expect(saveCampaign(envelope(unit('a')), 0).kind).toBe('ok');
  expect(() =>
    saveCampaign(envelope(unit('b'), unit('a', 'locust-lct-1l')), 1),
  ).toThrow(/assigned design/i);
  expect(readCampaign(campaignId)).toMatchObject({
    kind: 'ok',
    record: { version: 1 },
  });
  expect(assigned('b')).toBeNull();
  expect(assigned('a')?.unitRef).toBe(atlas.id);
});

it('refuses a missing saved revision before the campaign or any assignments become visible', () => {
  expect(() =>
    saveCampaign(envelope(unit('a'), unit('b', 'custom-missing', 7)), 0),
  ).toThrow(/custom-missing.*version 7/);
  expect(assigned('a')).toBeNull();
  expect(readCampaign(campaignId).kind).toBe('not_found');
});

it('refuses new versionless custom claims but preserves an existing unproven record', () => {
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'Unknown revision',
    data: atlas,
  });
  if (!created.success || !created.data) throw new Error('create failed');
  const old = { ...unit('old', created.data.id), sourceVersion: undefined };
  expect(() => saveCampaign(envelope(old), 0)).toThrow(/saved version/i);
  expect(readCampaign(campaignId).kind).toBe('not_found');
  expect(saveCampaign(envelope(), 0).kind).toBe('ok');
  db()
    .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
    .run(JSON.stringify({ ...envelope(old), version: 1 }), campaignId);
  expect(saveCampaign(envelope(old), 1).kind).toBe('ok');
  expect(assigned('old')).toBeNull();
  expect(readAssignedDesign(campaignId, old)).toMatchObject({
    kind: 'refused',
    message: expect.stringMatching(/no saved version/i),
  });
  expect(() =>
    saveCampaign(envelope(old, { ...old, unitId: 'new' }), 2),
  ).toThrow(/saved version/i);
  expect(assigned('new')).toBeNull();
});

it('does not invent an assignment for an existing catalog reference during a later save', () => {
  const old = envelope(unit('old'));
  expect(saveCampaign(envelope(), 0).kind).toBe('ok');
  db()
    .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
    .run(JSON.stringify({ ...old, version: 1 }), campaignId);
  expect(saveCampaign(envelope(unit('old'), unit('new')), 1).kind).toBe('ok');
  expect(assigned('old')).toBeNull();
  expect(assigned('new')?.unitRef).toBe(atlas.id);
});

it('keeps unresolved legacy entries unbound and captures a real unversioned catalog addition', () => {
  const legacy = { ...unit('a', 'unknown-catalog'), sourceVersion: undefined };
  const added = { ...unit('b'), sourceVersion: undefined };
  expect(saveCampaign(envelope(legacy, added), 0).kind).toBe('ok');
  expect(assigned('a')).toBeNull();
  expect(assigned('b')?.unitRef).toBe(atlas.id);
  expect(() => saveCampaign(envelope(unit('c', 'unknown-catalog')), 1)).toThrow(
    /unknown-catalog/,
  );
  expect(saveCampaign(envelope(unit('a'), added), 1).kind).toBe('ok');
  expect(assigned('a')?.unitRef).toBe(atlas.id);
});

it('keeps the journal head, campaign and assignments together when a checkpoint fails', async () => {
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db(),
    () => now,
  );
  const hostInstanceId = getOrCreateHostInstanceId();
  const initial = {
    hostInstanceId,
    occurredAt: now,
    envelope: envelope(unit('a')),
    baseVersion: 0,
  };
  expect(
    (
      await saveCampaignRecordThroughJournal(journal, {
        ...initial,
        purpose: 'genesis',
      })
    ).kind,
  ).toBe('ok');
  const heads = () =>
    db()
      .prepare('SELECT * FROM event_journal_stream_heads WHERE stream_id = ?')
      .all(campaignId);
  const before = heads();
  expect(before).toHaveLength(1);
  await expect(
    saveCampaignRecordThroughJournal(journal, {
      ...initial,
      purpose: 'checkpoint',
      baseVersion: 1,
      envelope: envelope(unit('a'), unit('b'), unit('c', 'custom-missing', 9)),
    }),
  ).rejects.toThrow(/version 9/);
  expect(heads()).toEqual(before);
  expect(assigned('b')).toBeNull();
  expect(assigned('a')?.unitRef).toBe(atlas.id);
  expect(readCampaign(campaignId)).toMatchObject({
    kind: 'ok',
    record: { version: 1 },
  });
});

it('refuses duplicate identities and never captures a stale save', () => {
  expect(() => saveCampaign(envelope(unit('a'), unit('a')), 0)).toThrow(
    /duplicate/i,
  );
  expect(assigned('a')).toBeNull();
  expect(saveCampaign(envelope(unit('a')), 0).kind).toBe('ok');
  expect(saveCampaign(envelope(unit('b')), 0).kind).toBe('conflict');
  expect(assigned('b')).toBeNull();
});
