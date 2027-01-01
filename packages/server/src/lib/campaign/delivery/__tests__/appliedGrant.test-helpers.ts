/** A player's device on the grant channel, through the production adapters. */
import assert from 'node:assert/strict';

import type { ICampaignGrant } from '@/lib/campaign/grants/ICampaignGrantStore';
import type { CampaignEventScope } from '@/types/campaign/CampaignSync';

import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import { mintVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { createCampaignGrantChannelDepsFromSqlite } from '@/lib/multiplayer/server/campaignGrantChannelDeps';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { depsForGrant } from '../buildScopedCampaignSnapshot';
import { recordParticipantAcknowledgement } from '../participantDeliveryCursor';
import { projectCampaignStreamForGrant } from '../projectCampaignStreamForGrant';

export function issueDeviceGrant(
  campaignId: string,
  participantId: string,
  scopes: readonly CampaignEventScope[] = ['campaign'],
  expiresAt = '9999-12-31T00:00:00.000Z',
): ICampaignGrant {
  return new SQLiteCampaignGrantStore(
    getSQLiteService().getDatabase(),
  ).issueGrant({
    campaignId,
    participantId,
    issuerPublicKey: 'issuer',
    scopes,
    issuedAt: '2026-01-01T00:00:00.000Z',
    expiresAt,
  });
}

/**
 * Sends the grant everything it may see and acknowledges the first `applied`
 * items of it, or all. Returns the acknowledged delivery number.
 */
export async function applyGrantItems(
  grant: ICampaignGrant,
  applied?: number,
  nowIso = new Date().toISOString(),
): Promise<number> {
  const { projectDeps } = createCampaignGrantChannelDepsFromSqlite({
    clock: () => nowIso,
  });
  const principal = mintVerifiedPrincipal(grant.participantId);
  const page = await projectCampaignStreamForGrant(
    depsForGrant(projectDeps, grant.grantId),
    { principal, grantId: grant.grantId, cursor: null },
  );
  assert.ok(page.kind === 'page');
  const last = page.items[(applied ?? page.items.length) - 1];
  assert.ok(last);
  const recorded = await recordParticipantAcknowledgement(
    getSQLiteService().getDatabase(),
    projectDeps,
    {
      principal,
      grantId: grant.grantId,
      deliveryEpochId: page.deliveryEpochId,
      ackedSequence: last.deliverySequence,
    },
    nowIso,
  );
  assert.ok(recorded.kind === 'applied' || recorded.kind === 'stale');
  return last.deliverySequence;
}
