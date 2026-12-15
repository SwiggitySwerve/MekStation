/**
 * Per-grant campaign delivery types (design D4, task 3.2).
 *
 * The privacy-owned delivery epoch is the sequence authority. This
 * module never mints a campaign-specific allocator or raw-journal
 * cursor. Wire items carry only the per-grant deliverySequence plus
 * the projected campaign event; journal positions, global revision,
 * commitPosition, and eventDigest stay off this surface so withheld
 * activity cannot be counted or timed.
 *
 * @see openspec/changes/archive/2026-12-09-design-campaign-authority-and-sync/design.md (D4)
 * @spec openspec/specs/campaign-replication/spec.md
 */

import type {
  IDeliveryCursor,
  IDeliveryEpochBaseline,
} from '@/lib/multiplayer/server/delivery/IDeliveryEpochStore';
import type {
  CampaignEventType,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { DELIVERY_EPOCH_STALE_MESSAGE } from '@/lib/multiplayer/server/delivery/IDeliveryEpochStore';

/**
 * Projector version bound into the delivery-epoch 8-tuple. Bump only
 * when the projection function itself changes; never take this from
 * a client field.
 *
 * 2: a restricted grant receives stored baselines under the shared
 * baseline law (campaignBaselineReachesViewer) instead of none, so an
 * epoch numbered under version 1 answers stale-epoch rather than number
 * a now-visible genesis after the items it already delivered.
 */
export const CAMPAIGN_GRANT_PROJECTOR_VERSION = 2 as const;

/** Injected clock. Delivery modules never read the system clock. */
export type CampaignGrantClock = () => string;

/**
 * Campaign event as delivered to one grant: the durable envelope minus
 * the source stream sequence. That sequence is a global journal
 * position; leaving it on the wire would let a consumer count gaps
 * from withheld events. Ordering authority is deliverySequence.
 *
 * Distributive Omit keeps the per-type payload discriminant so a
 * snapshot fold can reattach deliverySequence and call
 * applyCampaignEvent without a second payload union.
 */
export type ICampaignGrantProjectedEvent<
  T extends CampaignEventType = CampaignEventType,
> = T extends CampaignEventType ? Omit<ICampaignEvent<T>, 'sequence'> : never;

/**
 * One delivered item. This is the entire wire-visible row: sequence
 * assigned inside the grant's delivery epoch, plus the projected
 * event. No identity, reuse flag, or journal field belongs here.
 */
export interface ICampaignGrantDeliveryItem {
  readonly deliverySequence: number;
  readonly event: ICampaignGrantProjectedEvent;
}

export const CAMPAIGN_GRANT_DELIVERY_REFUSED_REASON =
  'no-active-membership' as const;

/**
 * Grant is not an active membership. Distinct from an empty page: the
 * resolver never minted a viewer and the scope filter did not run.
 */
export interface IProjectCampaignStreamRefused {
  readonly kind: 'refused';
  readonly reason: typeof CAMPAIGN_GRANT_DELIVERY_REFUSED_REASON;
}

declare const campaignGrantProjectionPositionBrand: unique symbol;

/**
 * Where a grant projection stopped reading the campaign stream, as an
 * opaque token: only projectCampaignStreamForGrant can read what it
 * stands for, so no journal position reaches a public result type. A
 * later projection of the same grant may be handed it back.
 */
export type CampaignGrantProjectionPosition = {
  readonly [campaignGrantProjectionPositionBrand]: true;
};

/**
 * Successful page of in-scope events. items may be empty when the
 * grant is active but no stamped scope matches; that is still a page,
 * not a membership refusal. position is where this projection stopped.
 */
export interface IProjectCampaignStreamPage {
  readonly kind: 'page';
  readonly deliveryEpochId: string;
  readonly effectiveGeneration: number;
  readonly items: readonly ICampaignGrantDeliveryItem[];
  readonly baseline: IDeliveryEpochBaseline;
  readonly position: CampaignGrantProjectionPosition;
  /**
   * The committed battle rules of the latest snapshot this grant's scopes
   * admit, through the whole stream read so far (carried by `position`),
   * even when the baseline law kept that snapshot out of `items`. Public by
   * design and never an item; absent when there are none.
   */
  readonly houseRules?: CampaignHouseRules;
}

/**
 * Cursor named a foreign or moved epoch. Mirrors projectWithCursor:
 * the caller receives a fresh baseline and no items; no sequence
 * assignment runs.
 */
export interface IProjectCampaignStreamStaleEpoch {
  readonly kind: 'stale-epoch';
  readonly message: typeof DELIVERY_EPOCH_STALE_MESSAGE;
  readonly newBaseline: IDeliveryEpochBaseline;
}

export type ProjectCampaignStreamResult =
  | IProjectCampaignStreamPage
  | IProjectCampaignStreamStaleEpoch
  | IProjectCampaignStreamRefused;

/**
 * How a null-cursor grant join is backfilled. full-stream is the
 * task-3.3 path (every in-scope item). snapshot-plus-tail is the
 * task-3.4 compression: a scoped CampaignSnapshotPublished plus the
 * items after its as-of deliverySequence. Callers MUST pass this
 * explicitly on the session; a missing choice must not flip behavior.
 */
export type CampaignGrantNullCursorBackfill =
  | 'full-stream'
  | 'snapshot-plus-tail';

export type { IDeliveryCursor, IDeliveryEpochBaseline };
export { DELIVERY_EPOCH_STALE_MESSAGE };
