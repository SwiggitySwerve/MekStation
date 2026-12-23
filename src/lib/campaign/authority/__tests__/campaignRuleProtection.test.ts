import { diffCampaignFields } from '@/lib/campaign/authority/campaignCommandFieldSet';
/**
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { parseCampaignIntent } from '@/types/campaign/campaignSyncSchemas';

const selection = {
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 2,
  overrides: { rangedPenaltyPerWound: 0 },
} as const;

it('discards a forged selection on the initial ordinary whole-record write', () => {
  resetSQLiteService();
  try {
    getSQLiteService({ path: ':memory:' }).initialize();
    const envelope = buildSerializedCampaign(
      buildPopulatedCampaign(),
      'device',
      0,
    );
    const result = saveCampaign(
      { ...envelope, body: { ...envelope.body, houseRules: selection } },
      0,
    );
    expect(result.kind).toBe('ok');
    const read = readCampaign(envelope.campaignId);
    if (read.kind !== 'ok') throw new Error(read.kind);
    expect(read.record.body).not.toHaveProperty('houseRules');
  } finally {
    resetSQLiteService();
  }
});

it('classifies rules as one field and compares values independently of key order', () => {
  const state = createEmptyCampaignState('alpha');
  const changed = { ...state, houseRules: selection };
  expect(diffCampaignFields(state, changed)).toEqual(['houseRules']);
  expect(
    diffCampaignFields(changed, { ...changed, houseRules: { ...selection } }),
  ).toEqual([]);
  expect(
    diffCampaignFields(changed, {
      ...changed,
      houseRules: { ...selection, overrides: {} },
    }),
  ).toEqual(['houseRules']);
});

it('keeps SetHouseRules outside the shared intent route', () => {
  expect(
    parseCampaignIntent({
      kind: 'SetHouseRules',
      campaignId: 'alpha',
      intentId: 'one',
      payload: selection,
    }),
  ).toBeNull();
});
