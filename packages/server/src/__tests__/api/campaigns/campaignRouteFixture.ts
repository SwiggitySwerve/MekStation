import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IVaultIdentity } from '@/types/vault';

import { importCampaignBaseline } from '@/lib/campaign/authority/campaignAuthorityMigration';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  issuePlayerToken,
  type IIssueTokenOptions,
} from '@/lib/multiplayer/client/issuePlayerToken';
import { writeCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { generateKeyPair } from '@/services/vault/IdentityService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { encodeTokenForWire } from '@/types/multiplayer/Player';

/** One self-issued bearer token plus the principal it names. */
export interface IHolder {
  readonly playerId: string;
  readonly wire: string;
}

/** A fresh self-issued identity named `label`. */
export async function mintIdentity(label: string): Promise<IVaultIdentity> {
  const keys = await generateKeyPair();
  return {
    id: `identity-${label}`,
    displayName: label,
    publicKey: Buffer.from(keys.publicKey).toString('base64'),
    privateKey: Buffer.from(keys.privateKey).toString('base64'),
    friendCode: 'AAAA-BBBB-CCCC-DDDD',
    createdAt: '2026-09-23T00:00:00.000Z',
  };
}

/**
 * One bearer of `identity` and the principal it names. Each call is a new
 * token of the same identity - what a second window of one profile holds.
 */
export async function bearerOf(
  identity: IVaultIdentity,
  options?: IIssueTokenOptions,
): Promise<IHolder> {
  const token = await issuePlayerToken(identity, options);
  return { playerId: token.playerId, wire: encodeTokenForWire(token) };
}

/** A bearer of a new identity. */
export async function mintHolder(
  label: string,
  options?: IIssueTokenOptions,
): Promise<IHolder> {
  return bearerOf(await mintIdentity(label), options);
}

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
 * The shared populated fixture under `campaignId`, with one unit per force
 * (its forces double-claim unit ids, which the genesis projection refuses).
 */
export function disjointCampaign(campaignId: string): ICampaign {
  const campaign = buildPopulatedCampaign();
  const forces = Array.from(campaign.forces.values());
  return {
    ...campaign,
    id: campaignId,
    forces: new Map(
      forces.map((force, index) => [
        force.id,
        { ...force, unitIds: [`unit-${index}`] },
      ]),
    ),
  };
}
