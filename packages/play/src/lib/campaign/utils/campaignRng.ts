/**
 * Campaign Daily RNG — seeded random streams for day processors
 *
 * Per audit finding D-10 (2026-06-09 audit, remediation W3.4): daily
 * outcome rolls (healing checks, turnover, markets, scenario generation,
 * random events, acquisition) previously drew from raw `Math.random`,
 * making campaign days unreplayable. Every processor now derives its
 * rolls from a deterministic stream keyed by:
 *
 *   (campaign seed, processed day, processor id)
 *
 * - The campaign seed is `campaign.rngSeed`, stamped at campaign creation
 *   and persisted with the campaign (see `SerializedCampaignState.rngSeed`).
 *   Legacy campaigns without a seed fall back to a hash of the campaign id
 *   so they are replayable too (just with an id-derived seed).
 * - The day key makes consecutive days roll differently.
 * - The processor id isolates streams: registration-order changes or a
 *   processor consuming more/fewer rolls never shifts the draws another
 *   processor sees.
 *
 * @module lib/campaign/utils/campaignRng
 */

import type { ICampaign } from '@/types/campaign/Campaign';

import { SeededRandom } from '@/simulation/core/SeededRandom';

/** Random function shape every campaign roll consumer accepts: [0, 1). */
export type RandomFn = () => number;

/** The same two inputs are available on the stored campaign body. */
type SeededCampaign = Pick<ICampaign, 'id'> & { readonly rngSeed?: number };

import { identitySeed } from '@/utils/gameplay/identitySeed';

/**
 * Resolve the campaign's RNG seed. Prefers the persisted `rngSeed`
 * (stamped at creation since the D-10 fix); legacy campaigns fall back
 * to a deterministic hash of the campaign id so replays still work.
 */
export function resolveCampaignSeed(campaign: SeededCampaign): number {
  return campaign.rngSeed !== undefined
    ? campaign.rngSeed >>> 0
    : identitySeed(campaign.id);
}

/**
 * Create the seeded daily random stream for one processor's run.
 *
 * Same campaign state (seed + currentDate) and same processor id always
 * produce the identical roll sequence — the replayability contract the
 * D-10 determinism tests assert.
 *
 * @param campaign - campaign being processed (provides the seed)
 * @param date - the day being processed (the pipeline's `processedDate`)
 * @param streamId - the consuming processor's id (stream isolation)
 */
export function createDailyRandom(
  campaign: ICampaign,
  date: Date,
  streamId: string,
): RandomFn {
  // Day key is the calendar date only — re-running the same day (e.g. a
  // failed-save replay) must reproduce identical rolls.
  const dayKey = date.toISOString().slice(0, 10);
  return createKeyedRandom(campaign, `${dayKey}:${streamId}`);
}

/**
 * A seeded stream for one fact that is not tied to a day, such as one match:
 * the same campaign seed and key always roll the same.
 */
export function createKeyedRandom(
  campaign: SeededCampaign,
  key: string,
): RandomFn {
  const rng = new SeededRandom(
    (resolveCampaignSeed(campaign) ^ identitySeed(key)) >>> 0,
  );
  return () => rng.next();
}
