/**
 * Durable campaign-session membership store.
 *
 * The socket layer decides admission per connection today. This is the
 * record that outlives the connection, so membership survives a restart
 * and can be revoked without waiting for the member to reconnect.
 *
 * Two rules are enforced here rather than left to callers, because both
 * are the kind that a caller "handles" until the one path that doesn't:
 *
 * - **One active GM per session.** A second GM is an authority split,
 *   and the schema's partial unique index makes it impossible rather
 *   than merely discouraged. The store surfaces it as a typed refusal
 *   instead of a raw constraint error.
 * - **Two tactical player seats.** A count, which SQLite cannot express
 *   as a constraint, so it lives next to the insert that could violate
 *   it and is checked inside the same transaction.
 *
 * Revocation writes a timestamp. Deleting the row would lose the fact
 * that the participant was ever a member - what the audit timeline needs
 * - and would make revoke-then-rejoin look like never having left.
 */

import type {
  CampaignSeat,
  ICampaignSessionMembership,
  BindParticipantResult,
} from '@/lib/events/storeCapabilityPorts';

import { TACTICAL_SEAT_LIMIT } from '@/lib/events/storeCapabilityPorts';
import { isSqliteUniqueConstraintError } from '@/services/persistence/sqliteConstraintErrors';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

interface IRow {
  readonly campaign_id: string;
  readonly session_id: string;
  readonly participant_id: string;
  readonly seat: CampaignSeat;
  readonly bound_at: string;
  readonly revoked_at: string | null;
}

function toMembership(row: IRow): ICampaignSessionMembership {
  return {
    campaignId: row.campaign_id,
    sessionId: row.session_id,
    participantId: row.participant_id,
    seat: row.seat,
    boundAt: row.bound_at,
    revokedAt: row.revoked_at,
  };
}

/**
 * Binds a participant to a session seat.
 *
 * The seat checks and the insert run in ONE transaction: counting free
 * seats and then inserting as separate statements would let two
 * simultaneous joins each see one seat left and both take it.
 *
 * Takes the write lock before it reads: SQLite waits for another writer only
 * then. A transaction that has already read fails at once instead, and that
 * closed the joining guest's connection.
 */
export function bindCampaignSessionParticipant(input: {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly participantId: string;
  readonly seat: CampaignSeat;
  readonly boundAt: string;
}): BindParticipantResult {
  const db = getSQLiteService().getDatabase();
  const tx = db.transaction((): BindParticipantResult => {
    const existing = db
      .prepare(
        `SELECT * FROM campaign_session_participant
         WHERE campaign_id = ? AND session_id = ? AND participant_id = ?`,
      )
      .get(input.campaignId, input.sessionId, input.participantId) as
      | IRow
      | undefined;
    if (existing) {
      if (existing.revoked_at !== null) {
        // Readmitting a revoked participant is a decision someone has to
        // make explicitly; silently reinstating them on reconnect would
        // make revocation last exactly until they tried again.
        return { kind: 'revoked' };
      }
      return { kind: 'already-bound', membership: toMembership(existing) };
    }

    if (input.seat === 'player') {
      const taken = db
        .prepare(
          `SELECT COUNT(*) AS n FROM campaign_session_participant
           WHERE campaign_id = ? AND session_id = ?
             AND seat = 'player' AND revoked_at IS NULL`,
        )
        .get(input.campaignId, input.sessionId) as { n: number };
      if (taken.n >= TACTICAL_SEAT_LIMIT) {
        return { kind: 'tactical-seats-full', limit: TACTICAL_SEAT_LIMIT };
      }
    }

    try {
      db.prepare(
        `INSERT INTO campaign_session_participant
           (campaign_id, session_id, participant_id, seat, bound_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, NULL)`,
      ).run(
        input.campaignId,
        input.sessionId,
        input.participantId,
        input.seat,
        input.boundAt,
      );
    } catch (error) {
      // The single-active-GM index is the authority on that rule; this
      // turns its raw violation into the typed refusal a caller can act
      // on, rather than letting a constraint error cross the boundary.
      if (isSqliteUniqueConstraintError(error)) {
        return { kind: 'gm-seat-taken' };
      }
      throw error;
    }

    return {
      kind: 'bound',
      membership: {
        campaignId: input.campaignId,
        sessionId: input.sessionId,
        participantId: input.participantId,
        seat: input.seat,
        boundAt: input.boundAt,
        revokedAt: null,
      },
    };
  });
  return tx.immediate();
}

/**
 * The participant's ACTIVE membership, or null.
 *
 * Null for a revoked row as well as a missing one - a caller asking "may
 * this socket attach?" must not be able to read a revoked membership as
 * a present one.
 */
export function activeCampaignSessionMembership(
  campaignId: string,
  sessionId: string,
  participantId: string,
): ICampaignSessionMembership | null {
  const row = getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT * FROM campaign_session_participant
       WHERE campaign_id = ? AND session_id = ? AND participant_id = ?
         AND revoked_at IS NULL`,
    )
    .get(campaignId, sessionId, participantId) as IRow | undefined;
  return row ? toMembership(row) : null;
}

/**
 * Whether THIS participant holds an active `gm` seat on this campaign,
 * in whichever session holds it.
 *
 * Asks about the caller rather than fetching "the GM" and comparing. The
 * difference is not cosmetic: a fetch-then-compare has to pick one row
 * out of the campaign, so its answer depends on the ordering it picked -
 * and a campaign carrying two co-op sessions has two active GM rows for
 * that ordering to choose between (the partial unique index
 * `idx_campaign_session_single_gm` is per (campaign, session), not per
 * campaign). It was also weak to test: a seat filter widened to accept
 * players still refused a seated player whenever the GM's row happened
 * to sort first, so the fixtures were doing the refusing.
 *
 * Campaign-scoped rather than session-scoped because the caller that
 * needs it - the share surface's authorization gate - is addressed by
 * campaign id alone and has no session id to quote.
 *
 * A revoked GM is NOT active: `revoked_at IS NULL` is what separates
 * "the GM" from "someone who used to be the GM", and an authorization
 * gate must not read the second as the first.
 */
export function isActiveCampaignGm(
  campaignId: string,
  participantId: string,
): boolean {
  const row = getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT 1 AS present FROM campaign_session_participant
       WHERE campaign_id = ? AND participant_id = ?
         AND seat = 'gm' AND revoked_at IS NULL
       LIMIT 1`,
    )
    .get(campaignId, participantId) as { present: number } | undefined;
  return row !== undefined;
}

/**
 * Whether this campaign has ANY active participant at all.
 *
 * Deliberately campaign-scoped, unlike its two neighbours: this asks
 * whether there is anybody to authorize AGAINST, which is a property of
 * the campaign and not of a caller. It is the one question in this file
 * that a caller's identity cannot answer.
 */
export function campaignHasAnyActiveSeat(campaignId: string): boolean {
  const row = getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT 1 AS present FROM campaign_session_participant
       WHERE campaign_id = ? AND revoked_at IS NULL
       LIMIT 1`,
    )
    .get(campaignId) as { present: number } | undefined;
  return row !== undefined;
}

/**
 * Whether THIS participant holds ANY active seat on this campaign - GM
 * or player - in whichever session holds it.
 *
 * Sibling of `isActiveCampaignGm`, and caller-scoped for the same
 * reason: the question is asked ABOUT the caller, so no row ordering
 * stands between a stranger and their refusal.
 *
 * The seat distinction is deliberate rather than absent. Administering
 * who may READ a campaign is the GM's alone (`isActiveCampaignGm`);
 * COMMANDING one is something every participant does, so a gate that
 * demanded the GM seat here would refuse the players the campaign
 * exists for.
 */
export function isActiveCampaignSeat(
  campaignId: string,
  participantId: string,
): boolean {
  const row = getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT 1 AS present FROM campaign_session_participant
       WHERE campaign_id = ? AND participant_id = ?
         AND revoked_at IS NULL
       LIMIT 1`,
    )
    .get(campaignId, participantId) as { present: number } | undefined;
  return row !== undefined;
}

/**
 * Whether the host of a live session may still write its campaign: while they
 * hold its `gm` seat. A host can register before the first seat is bound, so
 * one without a seat passes until anybody has one. A revocation, or a session
 * whose other players are seated, is never such a new registration.
 */
export function hostMayWrite(session: {
  readonly campaignId: string;
  readonly matchId: string;
  readonly hostPlayerId: string;
}): boolean {
  const { campaignId, matchId, hostPlayerId } = session;
  const key = [campaignId, matchId, hostPlayerId] as const;
  const seat = activeCampaignSessionMembership(...key);
  if (seat) return seat.seat === 'gm';
  return (
    !isRevokedCampaignSessionParticipant(...key) &&
    listActiveCampaignSessionParticipants(campaignId, matchId).length === 0
  );
}

/** Every active membership for a session, GM first then seat order. */
export function listActiveCampaignSessionParticipants(
  campaignId: string,
  sessionId: string,
): readonly ICampaignSessionMembership[] {
  return (
    getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT * FROM campaign_session_participant
         WHERE campaign_id = ? AND session_id = ? AND revoked_at IS NULL
         ORDER BY seat, bound_at, participant_id`,
      )
      .all(campaignId, sessionId) as IRow[]
  ).map(toMembership);
}

/** Every seat given on a campaign in any of its sessions, revoked too. */
export function listCampaignSeats(
  campaignId: string,
): readonly ICampaignSessionMembership[] {
  return (
    getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT * FROM campaign_session_participant WHERE campaign_id = ?`,
      )
      .all(campaignId) as IRow[]
  ).map(toMembership);
}

/** Every player seat this participant was given on a campaign, revoked too. */
export function listCampaignPlayerSeats(
  campaignId: string,
  participantId: string,
): readonly ICampaignSessionMembership[] {
  return (
    getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT * FROM campaign_session_participant
         WHERE campaign_id = ? AND participant_id = ? AND seat = 'player'`,
      )
      .all(campaignId, participantId) as IRow[]
  ).map(toMembership);
}

/**
 * Revokes a membership. Idempotent, and never deletes. A seat given after
 * `revokedAt` stays: a campaign's record also holds the removals of its
 * earlier sessions, and a player invited to a new one keeps that seat.
 *
 * Returns whether this call performed the revocation, so a caller can
 * tell "I revoked them" from "they were already out" without reading the
 * row back and racing another revoker.
 */
export function revokeCampaignSessionParticipant(input: {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly participantId: string;
  readonly revokedAt: string;
}): boolean {
  const result = getSQLiteService()
    .getDatabase()
    .prepare(
      `UPDATE campaign_session_participant
         SET revoked_at = ?
       WHERE campaign_id = ? AND session_id = ? AND participant_id = ?
         AND revoked_at IS NULL AND bound_at <= ?`,
    )
    .run(
      input.revokedAt,
      input.campaignId,
      input.sessionId,
      input.participantId,
      input.revokedAt,
    );
  return result.changes > 0;
}

/**
 * Whether the membership row exists and has a revocation timestamp.
 *
 * A missing row and an active row are both "not revoked". The
 * campaign socket needs that distinction: activeCampaignSessionMembership
 * reports a revoked member as absent, so a newcomer and a revoked
 * member look identical through that lens. This query lives
 * here so that campaignSessionMembershipPort does not open SQLite itself.
 */
export function isRevokedCampaignSessionParticipant(
  campaignId: string,
  sessionId: string,
  participantId: string,
): boolean {
  const row = getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT revoked_at FROM campaign_session_participant
       WHERE campaign_id = ? AND session_id = ? AND participant_id = ?`,
    )
    .get(campaignId, sessionId, participantId) as
    | { revoked_at: string | null }
    | undefined;
  return row !== undefined && row.revoked_at !== null;
}
