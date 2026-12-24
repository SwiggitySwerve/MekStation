/**
 * A review offer proves which public settings reached an authenticated seat.
 * The offer never binds unrelated campaign writes or exposes a journal cut.
 */
import type Database from 'better-sqlite3';

import { randomUUID } from 'node:crypto';

import type { ICampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
import type { ICampaignSessionMembership } from '@/lib/events/storeCapabilityPorts';
import type { ICampaignWireViewer } from '@/lib/multiplayer/server/campaignWireScopeBoundary';
import type {
  BattleRulesRequest,
  SharedRulesView,
} from '@/types/campaign/SharedBattleRules';
import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import { hashState } from '@/utils/events/hashUtils';

interface IReviewRow {
  readonly participantId: string;
  readonly binding: string;
  readonly offerId: string;
  readonly reviewed: number;
}

export class RulesReviewRequired extends Error {
  constructor() {
    super('Review the current battle rules before launching.');
  }
}

export function ensureRuleReviews(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS campaign_rule_reviews (
 campaign_id TEXT NOT NULL, session_id TEXT NOT NULL, participant_id TEXT NOT NULL,
 binding TEXT NOT NULL, offer_id TEXT NOT NULL UNIQUE, reviewed INTEGER NOT NULL CHECK(reviewed IN (0,1)),
 PRIMARY KEY(campaign_id,session_id,participant_id)
 )`);
}

/** Canonical v1 authority identity of one viewer. Includes membership
 * incarnation and proven public scope, never presentation state.
 */
function campaignViewerAuthorityFingerprint(
  membership: ICampaignSessionMembership,
  viewer: ICampaignWireViewer,
): string {
  return JSON.stringify([
    1,
    membership.campaignId,
    membership.sessionId,
    membership.participantId,
    membership.seat,
    membership.boundAt,
    viewer.participantId,
    viewer.isGm,
  ]);
}

/** Read-only launch checks never create an offer on a participant's behalf. */
export function campaignRuleReviews(
  db: Database.Database,
  members: readonly ICampaignSessionMembership[],
  head: ICampaignLaunchHead,
  rules: IHouseRuleReview,
  request?: { readonly actor: string; readonly command: BattleRulesRequest },
): Pick<SharedRulesView, 'reviewed' | 'offerId' | 'awaitingCount'> {
  const first = members[0];
  if (!first || !members.some((member) => member.seat === 'gm'))
    throw new RulesReviewRequired();
  const { campaignId, sessionId } = first;
  const rows = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='campaign_rule_reviews'",
    )
    .get()
    ? (db
        .prepare(`SELECT participant_id AS participantId,binding,offer_id AS offerId,reviewed
 FROM campaign_rule_reviews WHERE campaign_id=? AND session_id=?`)
        .all(campaignId, sessionId) as IReviewRow[])
    : [];
  let awaitingCount = 0;
  let reviewed = false;
  let offerId: string | null = null;
  for (const member of members) {
    const { participantId } = member;
    const seat = campaignViewerAuthorityFingerprint(member, {
      participantId,
      isGm: member.seat === 'gm',
    });
    // A reset back to earlier values starts a new review. A save that
    // leaves the selection alone has no effect on the receipt.
    const binding = hashState([
      seat,
      head.branchId,
      head.effectiveGeneration,
      rules.selection.revision,
      rules.digest,
    ]);
    const current = rows.find(
      (row) => row.participantId === participantId && row.binding === binding,
    );
    let accepted = current?.reviewed === 1;
    if (request?.actor === participantId) {
      if (!db.inTransaction)
        throw new Error('Campaign review requires the source transaction');
      const { command } = request;
      if (command.kind === 'AcknowledgeHouseRules') {
        if (
          current?.offerId !== command.offerId ||
          command.digest !== rules.digest
        )
          throw new RulesReviewRequired();
        if (!accepted) {
          const result = db
            .prepare(
              'UPDATE campaign_rule_reviews SET reviewed=1 WHERE offer_id=? AND binding=? AND reviewed=0',
            )
            .run(command.offerId, binding);
          if (result.changes !== 1) throw new RulesReviewRequired();
          accepted = true;
        }
      }
      offerId = current?.offerId ?? randomUUID();
      if (!current)
        db.prepare(`INSERT INTO campaign_rule_reviews(campaign_id,session_id,participant_id,binding,offer_id,reviewed)
    VALUES (?,?,?,?,?,0) ON CONFLICT(campaign_id,session_id,participant_id) DO UPDATE SET
    binding=excluded.binding,offer_id=excluded.offer_id,reviewed=0`).run(
          campaignId,
          sessionId,
          participantId,
          binding,
          offerId,
        );
      reviewed = accepted;
    }
    if (!accepted) awaitingCount++;
  }
  if (request && !offerId) throw new RulesReviewRequired();
  return { reviewed, offerId, awaitingCount };
}
