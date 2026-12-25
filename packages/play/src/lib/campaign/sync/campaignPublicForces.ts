/**
 * Which units a force holds and who commands it are public to every campaign
 * viewer. A viewer from whom a private act was withheld is never sent a later
 * whole-state snapshot (`campaignBaselineReachesViewer`), so the host watches
 * the public forces here and tells guests when they move.
 */

import type {
  CampaignEventScope,
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

type PublicForces = Pick<
  ICampaignAuthoritativeState,
  'forceUnits' | 'forceCommand'
>;

/**
 * The forces in the latest snapshot of `events` that `admits` lets through;
 * `before` when there is none.
 */
export function campaignPublicForces(
  events: readonly ICampaignEvent[],
  admits: (scope: CampaignEventScope) => boolean,
  before?: PublicForces,
): PublicForces | undefined {
  const latest = events.findLast(
    (event): event is ICampaignEvent<'CampaignSnapshotPublished'> =>
      event.type === 'CampaignSnapshotPublished' && admits(event.scope),
  );
  if (!latest) return before;
  const { forceUnits, forceCommand } = latest.payload.state;
  // An older save may carry neither; an absent key stays absent.
  return {
    ...(forceUnits && { forceUnits }),
    ...(forceCommand && { forceCommand }),
  };
}
