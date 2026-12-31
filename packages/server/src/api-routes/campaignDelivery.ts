import type { NextApiRequest, NextApiResponse } from 'next';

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
import {
  activeCampaignSessionMembership,
  isRevokedCampaignSessionParticipant,
  listActiveCampaignSessionParticipants,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { readCampaignWrite } from '@/services/campaignPersistence/CampaignWriteReceipts';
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
