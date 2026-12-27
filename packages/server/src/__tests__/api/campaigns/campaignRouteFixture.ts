import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignIntent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { importCampaignBaseline } from '@/lib/campaign/authority/campaignAuthorityMigration';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { writeCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

export {
  bearerOf,
  mintHolder,
  mintIdentity,
  type IHolder,
} from '../holders.test-helpers';

/** The populated campaign under `campaignId` as this host would have stored it. */
export function storedCampaign(
  campaignId: string,
  authority: SerializedCampaign['authority'] = { role: 'source' },
): SerializedCampaign {
  return {
    ...buildSerializedCampaign(
      { ...buildPopulatedCampaign(), id: campaignId },
      'device-test',
      1,
    ),
    instanceId: 'local-host',
    authority,
  };
}

/** Imports an otherwise empty campaign with a balance of 1,000,000 at revision 1. */
export async function importBaseline(campaignId: string, now: string) {
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    getSQLiteService().getDatabase(),
    () => now,
  );
  const imported = await importCampaignBaseline(journal, {
    campaignId,
    state: { ...createEmptyCampaignState(campaignId), balance: 1_000_000 },
    sourceSnapshotRevision: 1,
    importedAt: now,
  });
  if (imported.kind !== 'imported') throw new Error(imported.kind);
  return { journal, marker: imported.marker };
}

/** Imports the baseline and puts the campaign straight on journal authority. */
export async function seedJournalCampaign(
  campaignId: string,
  now: string,
): Promise<void> {
  const { marker } = await importBaseline(campaignId, now);
  writeCampaignMigrationMarker({ ...marker, state: 'journal' });
}

/**
 * The shared populated fixture under `campaignId` (its own id without one),
 * with one unit per force (its forces double-claim unit ids, which the
 * genesis projection refuses).
 */
/** SpendFunds intents for repairs, against one campaign. */
export const repairsSpend =
  (campaignId: string) =>
  (amount: number, intentId: string): ICampaignIntent => ({
    campaignId,
    intentId,
    kind: 'SpendFunds',
    payload: { amount, reason: 'repairs' },
  });

export function disjointCampaign(campaignId?: string): ICampaign {
  const campaign = buildPopulatedCampaign();
  const forces = Array.from(campaign.forces.values());
  return {
    ...campaign,
    id: campaignId ?? campaign.id,
    forces: new Map(
      forces.map((force, index) => [
        force.id,
        { ...force, unitIds: [`unit-${index}`] },
      ]),
    ),
  };
}
