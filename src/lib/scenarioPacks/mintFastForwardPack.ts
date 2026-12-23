/**
 * Fast-Forward Pack Dump Helper (task 5.1)
 *
 * The mint-from-fast-forward minter mode (design D7 layer 1) needs to dump
 * a headless `fastForwardCampaign()` run's end-state campaign into a
 * `CampaignPackPayload` — the SAME shape `loadCampaignPack` expects (design
 * D3/D4). Two things a live-UI mint (task 3.2's flow-checkpoint minter,
 * which captures via a live `GET /api/campaigns/:id`) gets for free that a
 * headless jest run does not:
 *
 *  1. **A roster-projection snapshot.** The live GET returns whatever the
 *     server persisted. Headless runs read the same roster projection
 *     as campaign saves. The pack builder also requires a match with the
 *     requested campaign ID before it can include the roster.
 *  2. **The envelope wrap + canonicalization pass**, composed here as one
 *     call so every fast-forward mint mode (economy, maintenance) shares
 *     the exact same dump path — `buildSerializedCampaign` (pre-existing
 *     `campaign-persistence` production code, `campaignEnvelope.ts:32-47`,
 *     consumed as-is per the zero-production-touch non-goal) followed by
 *     `canonicalizePackPayload` (design D11, task 2.2) so every fast-forward
 *     pack payload becomes a true id-template exactly like the
 *     flow-checkpoint packs (groups 3/4).
 *
 * @spec openspec/changes/add-scenario-packs/specs/scenario-packs/spec.md
 * @spec openspec/changes/add-scenario-packs/design.md (D7 layer 1, D11)
 */

import type { CampaignPackPayload } from '@/lib/scenarioPacks/packSchemas';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaignRosterState } from '@/types/campaign/SerializedCampaign';

import {
  buildSerializedCampaign,
  getDeviceId,
} from '@/lib/campaign/persistence';
import { campaignPackSchema } from '@/lib/scenarioPacks/packSchemas';
import { canonicalizePackPayload } from '@/lib/scenarioPacks/packStamping';
import { snapshotCampaignRoster } from '@/stores/campaign/campaignRosterStore.helpers';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

/**
 * Builds a `SerializedCampaignRosterState` snapshot from the LIVE
 * `useCampaignRosterStore` for `campaignId` — the roster-projection
 * companion `buildSerializedCampaign`'s `rosterProjection` parameter
 * expects. Throws if the roster store's own `campaignId` doesn't match
 * (a mint driving the wrong roster into a pack is exactly the kind of
 * silent-drift bug this capability's whole fail-loud posture defends
 * against — never soft-skip to an empty/mismatched projection).
 */
export function buildFastForwardRosterProjectionSnapshot(
  campaignId: string,
): SerializedCampaignRosterState {
  const roster = useCampaignRosterStore.getState();
  const snapshot = snapshotCampaignRoster(campaignId, roster);
  if (!snapshot) {
    throw new Error(
      `buildFastForwardRosterProjectionSnapshot: roster store's campaignId "${roster.campaignId}" does not match requested "${campaignId}" — the fast-forward fixture must seed the roster store before minting`,
    );
  }
  return snapshot;
}

// =============================================================================
// Dump + canonicalize (module doc point 2)
// =============================================================================

export interface DumpFastForwardCampaignPackOptions {
  readonly packId: string;
  /** Defaults to `getDeviceId()` (the same call `putLiveCampaign` makes). */
  readonly originDeviceId?: string;
}

export interface DumpFastForwardCampaignPackResult {
  readonly payload: CampaignPackPayload;
}

/**
 * Wraps a fast-forward run's end-state `ICampaign` in a `SerializedCampaign`
 * envelope (production `buildSerializedCampaign`, unmodified) with a live
 * roster-projection snapshot attached, then runs it through
 * `canonicalizePackPayload` (design D11) so the result is a true id-template
 * ready for `campaignPackSchema.parse` + committing to
 * `e2e/scenario-packs/campaign/`.
 *
 * `version` is stamped `1` (the envelope's own first-write version, mirroring
 * a freshly-`createCampaign`'d campaign's first save) — the pack loader
 * always PUTs with `baseVersion: 0` regardless (design: "a fresh stamped id
 * is always an unseen row"), so this value is never read by the load path.
 */
export function dumpAndCanonicalizeFastForwardCampaign(
  campaign: ICampaign,
  options: DumpFastForwardCampaignPackOptions,
): DumpFastForwardCampaignPackResult {
  const rosterProjection = buildFastForwardRosterProjectionSnapshot(
    campaign.id,
  );
  const envelope = buildSerializedCampaign(
    campaign,
    options.originDeviceId ?? getDeviceId(),
    1,
    rosterProjection,
  );

  // A pack does not carry the retained-outcome history. `recentlyAppliedOutcomes`
  // holds the applied battles for 31 in-game days (full after-action reports,
  // about 140 KB for one battle and 1.3 MB for five), and each carries the
  // stamped campaign id inside its report log, which the id remap does not
  // cover. Nothing downstream needs it: the apply-once guard
  // (`processedBattleIds`) and the morale ledger (`moraleCountedMatchIds`)
  // stay in the body, and every other reader of the list is same-day. The
  // key is omitted, the form `campaignPackSchema` already treats as absent (it
  // never lists the key; the body is `.passthrough()`), and the deserializer
  // reads an absent key as no history.
  const { recentlyAppliedOutcomes: _retainedOutcomes, ...bodyWithoutHistory } =
    envelope.body;
  void _retainedOutcomes;

  // Fail-loud on the raw dump BEFORE canonicalizing (mirrors
  // `e2e/scenario-pack-minting.spec.ts`'s `captureCanonicalizeAndWrite` —
  // a malformed dump must never silently become a malformed committed
  // pack).
  const captured = campaignPackSchema.parse({
    ...envelope,
    body: bodyWithoutHistory,
  });

  const { payload: canonicalized } = canonicalizePackPayload(captured, {
    packId: options.packId,
  });

  // Round-trip validation (mirrors the flow-checkpoint minter's own
  // acceptance: "the canonicalized... payload must still satisfy the
  // campaign pack schema").
  campaignPackSchema.parse(canonicalized);

  return { payload: canonicalized };
}
