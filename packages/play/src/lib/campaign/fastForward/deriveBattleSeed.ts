/**
 * Deterministic per-battle engine seed derivation for the headless
 * campaign fast-forward suites.
 *
 * Why: without a `seed`, `GameEngine` draws one from `resolveBattleSeed`, so
 * headless fast-forward battles must always supply one from here.
 *
 * `seed = deriveBattleSeed(resolveCampaignSeed(campaign), scenarioId)`. The
 * scenario id (`scn-<contractId>-<dateKey>-<forceId>`) is fixed at
 * generation, so a battle fought a day later than in the fast-forward run
 * resolves with the same seed and any divergence is order-sensitivity, not
 * dice.
 *
 * @module lib/campaign/fastForward/deriveBattleSeed
 */

import { identitySeed } from '@/utils/gameplay/identitySeed';

/**
 * Derive a deterministic `GameEngine` seed from the campaign's resolved
 * RNG seed and a bridged scenario's stable id.
 *
 * Pure and total: no wall-clock input, no I/O, no randomness. Same
 * inputs always produce the same output; distinct scenario ids under the
 * same campaign seed produce (with overwhelming probability) distinct
 * seeds, since `fnv1a` is a well-distributed avalanche hash.
 *
 * @param campaignSeed - `resolveCampaignSeed(campaign)` — the caller
 *   resolves this once per battle from the LIVE campaign snapshot, never
 *   cached across days (a legacy campaign's id-derived fallback seed is
 *   itself deterministic, so no behavior differs by inlining vs caching —
 *   this signature just keeps the dependency explicit at the call site).
 * @param scenarioId - the bridged scenario's stable id
 *   (`scn-<contractId>-<dateKey>-<forceId>`) — fixed at generation time,
 *   NEVER the day the battle is actually fought.
 */
export function deriveBattleSeed(
  campaignSeed: number,
  scenarioId: string,
): number {
  return (campaignSeed ^ identitySeed(scenarioId)) >>> 0;
}
