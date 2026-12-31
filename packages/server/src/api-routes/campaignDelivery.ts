import type { NextApiRequest, NextApiResponse } from 'next';

import type { ICampaignWriteSettlement } from '@/lib/campaign/persistence/campaignDelivery';
import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import type { ICampaignWrite } from '@/services/campaignPersistence/CampaignWriteReceipts';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { isCampaignSourceHere } from '@/lib/campaign/authority/localCampaignSource';
import { hasSavedCampaignVersion } from '@/lib/campaign/delivery/campaignSourceVersion';
import {
  CAMPAIGN_CHANGES_HEADER,
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
  campaignWriteDigest,
} from '@/lib/campaign/persistence/campaignDelivery';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignReads';
import {
  activeCampaignSessionMembership,
  isRevokedCampaignSessionParticipant,
  listActiveCampaignSessionParticipants,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  readCampaignWrite,
  spendCampaignWrites,
} from '@/services/campaignPersistence/CampaignWriteReceipts';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { isValidUUID } from '@/utils/uuid';

import { isDoorGuest } from './doorGuest';
import { judgeLiveWrite } from './liveCampaignWriter';

/** A door guest never sees even the existence of a hidden campaign change. */
export async function deliveryRefusal(
  req: NextApiRequest,
  live: ICampaignHostRegistryEntry | null,
): Promise<401 | 403 | undefined> {
  if (isDoorGuest(req)) return 403;
  if (live) {
    const verdict = await judgeLiveWrite(req, live);
    if (verdict.kind === 'unverified') return 401;
    if (verdict.kind !== 'host') return 403;
  }
  return undefined;
}

/** Recheck after authentication and at delivery, including from a waiting request. */
export function stillCampaignWriter(
  id: string,
  live: ICampaignHostRegistryEntry | null,
): boolean {
  if (
    getCampaignHostRegistry().liveEntryFor(id) !== live ||
    findSoloWorkspace(getSQLiteService().getDatabase(), id)
  )
    return false;
  if (!live) return true;
  const key = [id, live.matchId, live.hostPlayerId] as const;
  const seat = activeCampaignSessionMembership(...key);
  if (seat) return seat.seat === 'gm';
  // A host can register before the first seat is bound. Never treat a
  // revocation or an existing session's missing GM as a new registration.
  return (
    !isRevokedCampaignSessionParticipant(...key) &&
    listActiveCampaignSessionParticipants(id, live.matchId).length === 0
  );
}

type SettlementResult =
  | { status: 200; body: ICampaignWriteSettlement }
  | { status: 400 | 401 | 403 | 409; body: { error: string } };

/**
 * A late PUT and the decision to refuse it must agree. Check who owns the
 * campaign after any opening host, then decide on the source's SQLite handle.
 * No campaign version or delivery notice is created by this decision.
 */
export async function settleSubmittedWrites(
  req: NextApiRequest,
  id: string,
): Promise<SettlementResult> {
  const { spend, instanceId, rootForceId } = (req.body ?? {}) as {
    spend?: unknown;
    instanceId?: unknown;
    rootForceId?: unknown;
  };
  if (
    !Array.isArray(spend) ||
    !spend.length ||
    !spend.every(isValidUUID) ||
    typeof instanceId !== 'string' ||
    !instanceId ||
    typeof rootForceId !== 'string' ||
    !rootForceId
  )
    return {
      status: 400,
      body: { error: 'Missing or invalid campaign source or save ids.' },
    };

  const registry = getCampaignHostRegistry();
  const live = registry.liveEntryFor(id);
  const refusal = await deliveryRefusal(req, live);
  const denied = { error: 'Only the host can settle a save of this campaign.' };
  if (refusal) return { status: refusal, body: denied };
  return registry.inTurnAfterHosts<SettlementResult>(id, async () => {
    if (!stillCampaignWriter(id, live)) return { status: 403, body: denied };
    const db = getSQLiteService().getDatabase();
    const outcome = db
      .transaction(() => {
        const stored = readCampaign(id);
        if (
          stored.kind !== 'ok' ||
          stored.record.instanceId !== instanceId ||
          stored.record.body.rootForceId !== rootForceId
        )
          return;
        return spendCampaignWrites(db, spend, stored.record);
      })
      .immediate();
    return outcome
      ? { status: 200, body: { outcome, spend } }
      : { status: 409, body: { error: 'This save cannot be settled here.' } };
  });
}

/** The server fingerprints the accepted plain body itself, never a claimed digest. */
export function submittedCampaignWrite(
  req: NextApiRequest,
): ICampaignWrite | 'invalid' | undefined {
  const id = req.headers[CAMPAIGN_WRITE_ID_HEADER];
  if (id === undefined) return;
  if (typeof id !== 'string' || !isValidUUID(id)) return 'invalid';
  return { id, digest: campaignWriteDigest(JSON.stringify(req.body)) };
}

export function acknowledgeCampaignWrite(
  res: NextApiResponse,
  id: string,
  version: number,
): void {
  res.setHeader(CAMPAIGN_WRITE_ID_HEADER, id);
  res.setHeader(CAMPAIGN_WRITE_VERSION_HEADER, String(version));
}

/** Call only after the same local writer or live host check as an ordinary save. */
export function offerCampaignDelivery(
  req: NextApiRequest,
  res: NextApiResponse,
  record: SerializedCampaign,
  accepted?: ICampaignWrite,
): void {
  const db = getSQLiteService().getDatabase();
  if (
    !isCampaignSourceHere(db, record) ||
    (!accepted && !hasSavedCampaignVersion(db, record))
  )
    return;
  res.setHeader(CAMPAIGN_CHANGES_HEADER, '1');
  if (accepted) {
    acknowledgeCampaignWrite(res, accepted.id, record.version);
    return;
  }
  const id = req.headers[CAMPAIGN_WRITE_ID_HEADER];
  const digest = req.headers[CAMPAIGN_WRITE_DIGEST_HEADER];
  if (
    typeof id !== 'string' ||
    !isValidUUID(id) ||
    typeof digest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(digest)
  )
    return;
  const version = readCampaignWrite(db, { id, digest }, record);
  if (typeof version === 'number') acknowledgeCampaignWrite(res, id, version);
}
