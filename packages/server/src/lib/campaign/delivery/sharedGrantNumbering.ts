/**
 * Numbering that an earlier version shared among all grants of one player.
 *
 * A device keeps one epoch for its whole stored copy, so a copy numbered back
 * then can go on only in that epoch. Where the player's grants show different
 * events, one view may keep it: the view whose visible events are exactly the
 * numbers handed out so far. Nothing else is numbered there any more, so the
 * answer never changes. New versions create no such epoch.
 */

import type Database from 'better-sqlite3';

import type { ICampaignGrant } from '@/lib/campaign/grants/ICampaignGrantStore';
import type { IEventJournal } from '@/lib/events/journal/EventJournalContract';

import { campaignStreamRef } from '@/lib/campaign/sync/campaignBranchRule';
import { campaignEventReachesViewer } from '@/lib/campaign/sync/campaignViewerProjection';
import {
  EVENT_JOURNAL_MAX_PAGE_SIZE,
  ROOT_EVENT_BRANCH_ID,
} from '@/lib/events/journal/EventJournalContract';

import type { ICampaignJournalEnvelope } from '../sync/JournalCampaignEventStore';
import type { ISharedGrantNumbering } from './CampaignGrantMembershipSource';

import { grantAllowsScope } from '../grants/campaignGrantGuards';
import { envelopeOf } from '../sync/JournalCampaignEventStore';
import { readParticipantDeliveryCursor } from './participantDeliveryCursor';
import { epochRequest } from './projectCampaignStreamForGrant';

export class SharedGrantNumbering implements ISharedGrantNumbering {
  /** Settled answers by epoch, so one channel compares the history once. */
  private readonly keepers = new Map<string, ICampaignGrant | null>();

  public constructor(
    private readonly db: Database.Database,
    private readonly journal: IEventJournal<ICampaignJournalEnvelope>,
  ) {}

  /**
   * Of several fitting views, the first one a device has acknowledged in
   * keeps the epoch, or else the first in the order given.
   */
  public async keeper(
    sessionRevision: number,
    grants: readonly ICampaignGrant[],
  ): Promise<ICampaignGrant | null> {
    const epochId = this.readEpoch(sessionRevision, grants[0]);
    if (epochId === null) return null;
    const settled = this.keepers.get(epochId);
    if (settled !== undefined) return settled;
    const numbered = this.readNumbered(epochId);
    // Nothing was numbered, so no device holds a copy in this epoch.
    if (numbered.length === 0) return null;
    const used = (grant: ICampaignGrant): boolean =>
      readParticipantDeliveryCursor(this.db, grant)?.deliveryEpochId ===
      epochId;
    let keeper: ICampaignGrant | null = null;
    for (const grant of [
      ...grants.filter(used),
      ...grants.filter((row) => !used(row)),
    ]) {
      if (!(await this.fits(grant, numbered))) continue;
      keeper = grant;
      break;
    }
    this.keepers.set(epochId, keeper);
    return keeper;
  }

  /** The epoch all grants of this player shared, or null if none exists. */
  private readEpoch(
    sessionRevision: number,
    grant: ICampaignGrant | undefined,
  ): string | null {
    if (grant === undefined) return null;
    const stream = epochRequest(grant.campaignId);
    const row = this.db
      .prepare(
        `SELECT epoch.delivery_epoch_id AS id FROM delivery_epoch AS epoch
           LEFT JOIN delivery_generation AS generation
             USING (campaign_session_id, stream_type, stream_id)
          WHERE epoch.principal_id = ? AND epoch.campaign_session_id = ?
            AND epoch.participant_id = ? AND epoch.membership_revision = ?
            AND epoch.stream_type = ? AND epoch.stream_id = ?
            AND epoch.projector_version = ?
            AND epoch.effective_generation =
                COALESCE(generation.effective_generation, 1)`,
      )
      .get(
        grant.participantId,
        grant.campaignId,
        grant.participantId,
        sessionRevision,
        stream.streamType,
        stream.streamId,
        stream.projectorVersion,
      ) as { readonly id: string } | undefined;
    return row?.id ?? null;
  }

  /** Event digests in the order they were numbered. */
  private readNumbered(epochId: string): readonly string[] {
    return this.db
      .prepare(
        `SELECT projected_event_identity FROM delivery_event_mapping
          WHERE delivery_epoch_id = ? ORDER BY delivery_sequence`,
      )
      .pluck()
      .all(epochId) as string[];
  }

  /** Whether the grant's first visible events are exactly the numbered ones. */
  private async fits(
    grant: ICampaignGrant,
    numbered: readonly string[],
  ): Promise<boolean> {
    let next = 0;
    let withheld = false;
    let afterRevision = 0;
    while (next < numbered.length) {
      const page = await this.journal.readStream({
        ...campaignStreamRef(grant.campaignId),
        branchId: ROOT_EVENT_BRANCH_ID,
        afterRevision,
        limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
      });
      for (const stored of page) {
        afterRevision = stored.streamRevision;
        if (next === numbered.length) return true;
        const visible = campaignEventReachesViewer(
          envelopeOf(stored),
          (scope) => grantAllowsScope(grant, scope),
          withheld,
        );
        if (!visible) withheld = true;
        else if (stored.eventDigest === numbered[next]) next += 1;
        else return false;
      }
      if (page.length < EVENT_JOURNAL_MAX_PAGE_SIZE) break;
    }
    return next === numbered.length;
  }
}
