/**
 * Session seat, host binding and device seat-credential checks. The seat
 * limit is the participant store's own constant; the host binding is what
 * `CampaignHostRegistry` restores from the match row (`hostPlayerId`) and
 * what `bindCampaignSyncConnection` then claims as the session's GM seat.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { TACTICAL_SEAT_LIMIT } from '@/services/campaignPersistence/CampaignSessionParticipantStore';

import {
  integer,
  type ISqliteLinkRow,
  parseJsonObject,
  text,
} from '../links/sqliteLinkReader';
import { SqliteLinkStore } from '../links/sqliteLinkTypes';
import { type IAccessContext, MATCH_SESSION_TABLE } from './accessContext';
import { AccessIssueCode, type ICopiedAccessCounts } from './accessTypes';

const PARTICIPANTS = 'campaign_session_participant';

interface ISessionSeats {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly activeGms: string[];
  activePlayers: number;
}

function timesValid(row: ISqliteLinkRow): boolean {
  const bound = Date.parse(text(row.cells.bound_at) ?? '');
  const revokedAt = row.cells.revoked_at;
  if (!Number.isFinite(bound)) return false;
  if (revokedAt === null) return true;
  const revoked = Date.parse(text(revokedAt) ?? '');
  return Number.isFinite(revoked) && revoked >= bound;
}

export function checkParticipants(context: IAccessContext): {
  readonly counts: ICopiedAccessCounts['participants'];
  readonly sessions: readonly ISessionSeats[];
} {
  const { campaign, campaigns, issues } = context;
  const sessions = new Map<string, ISessionSeats>();
  const counts = { total: 0, active: 0, revoked: 0, activeGms: 0 };
  for (const row of campaign.table(PARTICIPANTS).rows) {
    counts.total += 1;
    const campaignId = text(row.cells.campaign_id) ?? '';
    const sessionId = text(row.cells.session_id) ?? '';
    if (!campaigns.has(campaignId))
      issues.row(AccessIssueCode.ParticipantCampaignMissing, row);
    if (!timesValid(row))
      issues.row(AccessIssueCode.ParticipantTimesInvalid, row);
    const key = JSON.stringify([campaignId, sessionId]);
    const session = sessions.get(key) ?? {
      campaignId,
      sessionId,
      activeGms: [],
      activePlayers: 0,
    };
    sessions.set(key, session);
    if (row.cells.revoked_at !== null) {
      counts.revoked += 1;
      continue;
    }
    counts.active += 1;
    if (row.cells.seat === 'gm') {
      counts.activeGms += 1;
      session.activeGms.push(text(row.cells.participant_id) ?? '');
    } else {
      session.activePlayers += 1;
    }
  }
  for (const [key, session] of sessions) {
    if (session.activeGms.length > 1)
      issues.named(
        AccessIssueCode.SessionGmDuplicate,
        SqliteLinkStore.Campaign,
        PARTICIPANTS,
        key,
      );
    if (session.activePlayers > TACTICAL_SEAT_LIMIT)
      issues.named(
        AccessIssueCode.SessionSeatsOverLimit,
        SqliteLinkStore.Campaign,
        PARTICIPANTS,
        key,
      );
  }
  return { counts, sessions: [...sessions.values()] };
}

/**
 * Each seated session that the match copy holds must be hosted for the
 * same campaign, and its host must be the single active GM. A session
 * whose match row is gone is counted, not refused: the membership row is
 * history, and nothing can attach to a session without its match.
 */
export function checkSessionHosts(
  context: IAccessContext,
  sessions: readonly ISessionSeats[],
): ICopiedAccessCounts['sessions'] {
  const { matches, issues } = context;
  if (matches === null) return null;
  const rows = new Map(
    matches
      .table(MATCH_SESSION_TABLE)
      .rows.map((row) => [text(row.cells.match_id), row]),
  );
  let hosted = 0;
  let withoutMatch = 0;
  for (const session of sessions) {
    const row = rows.get(session.sessionId);
    if (row === undefined) {
      withoutMatch += 1;
      continue;
    }
    hosted += 1;
    const meta = parseJsonObject<IMatchMeta>(text(row.cells.meta_json));
    if (meta?.coopCampaign?.campaignId !== session.campaignId) {
      issues.row(AccessIssueCode.SessionCampaignMismatch, row);
      continue;
    }
    if (
      session.activeGms.length === 1 &&
      meta.hostPlayerId !== session.activeGms[0]
    ) {
      issues.row(AccessIssueCode.HostGmMismatch, row);
    }
  }
  return { hosted, withoutMatch };
}

/**
 * Device seat credentials: the generation is the fencing token, and the
 * repository records exactly one operation per (seat, generation), whose
 * kind is the seat's current state. A later operation than the seat holds
 * means the seat row went backwards.
 */
export function checkSeatCredentials(
  context: IAccessContext,
): ICopiedAccessCounts['seats'] {
  const { campaign, issues } = context;
  const operations = campaign.table('local_seat_credential_operations').rows;
  const bySeat = new Map<string, Map<number, string>>();
  for (const op of operations) {
    const seatId = text(op.cells.seat_id) ?? '';
    const generations = bySeat.get(seatId) ?? new Map<number, string>();
    bySeat.set(seatId, generations);
    generations.set(
      integer(op.cells.result_generation) ?? -1,
      text(op.cells.kind) ?? '',
    );
  }
  const seats = campaign.table('local_seat_credentials').rows;
  const counts = {
    provisioned: seats.length,
    active: 0,
    revoked: 0,
    operations: operations.length,
  };
  const keys = new Map<string, ISqliteLinkRow[]>();
  const seen = new Set<string>();
  for (const row of seats) {
    const seatId = text(row.cells.seat_id) ?? '';
    seen.add(seatId);
    const revoked = row.cells.revoked_at !== null;
    if (revoked) counts.revoked += 1;
    else counts.active += 1;
    const generation = integer(row.cells.generation) ?? -1;
    const generations = bySeat.get(seatId) ?? new Map<number, string>();
    if (generations.get(generation) !== (revoked ? 'revoke' : 'provision'))
      issues.row(AccessIssueCode.SeatGenerationUnrecorded, row);
    if (Math.max(-1, ...generations.keys()) > generation)
      issues.row(AccessIssueCode.SeatGenerationRegressed, row);
    const key = text(row.cells.public_key) ?? '';
    keys.set(key, [...(keys.get(key) ?? []), row]);
  }
  for (const op of operations) {
    if (!seen.has(text(op.cells.seat_id) ?? ''))
      issues.row(AccessIssueCode.SeatGenerationRegressed, op);
  }
  for (const shared of keys.values()) {
    if (shared.length < 2) continue;
    for (const row of shared) issues.row(AccessIssueCode.SeatKeyShared, row);
  }
  return counts;
}
