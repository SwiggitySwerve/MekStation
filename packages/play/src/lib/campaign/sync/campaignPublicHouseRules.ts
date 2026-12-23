/**
 * Committed battle rules are public to every admitted campaign viewer.
 *
 * SetHouseRules commits a whole-state `CampaignSnapshotPublished`. The
 * baseline law may withhold that snapshot from a restricted viewer because the
 * rest of its state can carry hidden effects. Only the validated rules cross:
 * the latest snapshot the viewer's scope admits is the committed selection.
 * @spec openspec/specs/coop-campaign-sync/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */

import type {
  CampaignEventScope,
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { campaignHouseRulesSchema } from '@/types/gameplay/HouseRules';

/**
 * The committed rules in `events` for this viewer, or `undefined` when the
 * latest admitted snapshot carries none or carries a value that fails the
 * strict committed-rules schema (drafts, preset names and unknown keys stay
 * private). `before` is the answer for the events preceding these (a grant
 * page read from a kept position) and stands only when none is admitted here.
 */
export function campaignCommittedHouseRules(
  events: readonly ICampaignEvent[],
  admits: (scope: CampaignEventScope) => boolean,
  before?: CampaignHouseRules,
): CampaignHouseRules | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event.type !== 'CampaignSnapshotPublished' || !admits(event.scope))
      continue;
    const parsed = campaignHouseRulesSchema.safeParse(
      event.payload.state.houseRules,
    );
    return parsed.success ? parsed.data : undefined;
  }
  return before;
}

/**
 * Put the committed rules on a restricted viewer's fold. A viewer admitted to
 * every scope folds the latest snapshot itself and is returned unchanged, as
 * is any state whose rules already match, so rule-free and historical payloads
 * keep their exact bytes.
 */
export function withCampaignPublicHouseRules(
  state: ICampaignAuthoritativeState,
  events: readonly ICampaignEvent[],
  admits: (scope: CampaignEventScope) => boolean,
): ICampaignAuthoritativeState {
  return withCommittedHouseRules(
    state,
    campaignCommittedHouseRules(events, admits),
    admits,
  );
}

/**
 * `withCampaignPublicHouseRules` for a caller that already holds the
 * committed rules (`campaignCommittedHouseRules`), such as the grant arm,
 * whose page carries them instead of the stream.
 */
export function withCommittedHouseRules(
  state: ICampaignAuthoritativeState,
  committed: CampaignHouseRules | undefined,
  admits: (scope: CampaignEventScope) => boolean,
): ICampaignAuthoritativeState {
  if (admits('gm') && admits('campaign')) return state;
  if (
    canonicalizeJsonV1(state.houseRules ?? null) ===
    canonicalizeJsonV1(committed ?? null)
  )
    return state;
  const { houseRules: _withheld, ...rest } = state;
  return committed === undefined ? rest : { ...rest, houseRules: committed };
}
