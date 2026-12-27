/**
 * Durable force claims for a co-op campaign session. The campaign has one
 * shared roster, so the claim is what says whose a force is, and the primary
 * key (not a read-then-write) settles a race between claimants.
 */

import type { ICampaignSessionForceClaim } from '@/lib/campaign/coop/campaignForceRecords';

import { getSQLiteService } from '../persistence/SQLiteService';

/** What the store did, or who stopped it. */
export type ClaimForceResult =
  | { readonly kind: 'claimed' }
  /** Same participant, same force. Re-sending a claim is not an error. */
  | { readonly kind: 'already-held' }
  | { readonly kind: 'held-by-other'; readonly participantId: string };

interface IClaimRow {
  readonly participant_id: string;
}

interface IFullClaimRow {
  readonly mission_id: string;
  readonly force_id: string;
  readonly participant_id: string;
}

/**
 * Claims across every mission: migration must refuse a force that has had two
 * holders.
 */
export function listCampaignSessionForceClaims(
  campaignId: string,
  sessionId: string,
): readonly ICampaignSessionForceClaim[] {
  return (
    getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT mission_id, force_id, participant_id
           FROM campaign_session_force_claim
          WHERE campaign_id = ? AND session_id = ?
          ORDER BY mission_id, force_id, participant_id`,
      )
      .all(campaignId, sessionId) as IFullClaimRow[]
  ).map((row) => ({
    missionId: row.mission_id,
    forceId: row.force_id,
    participantId: row.participant_id,
  }));
}

/**
 * Record that `participantId` holds `forceId` for this mission, unless
 * somebody else already does.
 */
export function claimCampaignSessionForce(input: {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly missionId: string;
  readonly forceId: string;
  readonly participantId: string;
  readonly claimedAt: string;
}): ClaimForceResult {
  const db = getSQLiteService().getDatabase();
  const claim = db.transaction((): ClaimForceResult => {
    const holder = readCampaignSessionForceHolder(input);
    if (holder !== null) {
      return holder === input.participantId
        ? { kind: 'already-held' }
        : { kind: 'held-by-other', participantId: holder };
    }

    db.prepare(
      `INSERT INTO campaign_session_force_claim
         (campaign_id, session_id, mission_id, force_id, participant_id, claimed_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      input.campaignId,
      input.sessionId,
      input.missionId,
      input.forceId,
      input.participantId,
      input.claimedAt,
    );
    return { kind: 'claimed' };
  });
  return claim.immediate();
}

/** A read only; `claimCampaignSessionForce` is what settles a race. */
export function readCampaignSessionForceHolder(input: {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly missionId: string;
  readonly forceId: string;
}): string | null {
  const row = getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT participant_id FROM campaign_session_force_claim
        WHERE campaign_id = ? AND session_id = ?
          AND mission_id = ? AND force_id = ?`,
    )
    .get(input.campaignId, input.sessionId, input.missionId, input.forceId) as
    | IClaimRow
    | undefined;
  return row?.participant_id ?? null;
}

/** Ascending by id; an unknown holder also gives an empty list. */
export function readCampaignSessionForcesHeldBy(input: {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly missionId: string;
  readonly participantId: string;
}): readonly string[] {
  return (
    getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT force_id FROM campaign_session_force_claim
          WHERE campaign_id = ? AND session_id = ?
            AND mission_id = ? AND participant_id = ?
          ORDER BY force_id`,
      )
      .all(
        input.campaignId,
        input.sessionId,
        input.missionId,
        input.participantId,
      ) as { readonly force_id: string }[]
  ).map((row) => row.force_id);
}
