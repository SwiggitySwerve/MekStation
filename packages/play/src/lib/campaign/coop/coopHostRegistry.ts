/**
 * Active co-op host registry.
 *
 * Browser-local `CampaignMatchHost` instances remain registered for
 * single-graph runtime features such as proposal handling. Production battle
 * reconciliation deliberately bypasses this registry
 * (`src/lib/campaign/coop/reconcileCoopOutcome.ts`).
 *
 * @module lib/campaign/coop/coopHostRegistry
 */

import type { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';

// =============================================================================
// Registry
// =============================================================================

const activeHosts = new Map<string, CampaignMatchHost>();

/**
 * Register a browser-local host for runtime features that require a shared
 * in-process graph. Returns an unregister function that cannot remove a newer
 * host for the same campaign.
 */
export function registerActiveCoopHost(host: CampaignMatchHost): () => void {
  activeHosts.set(host.campaignId, host);
  return () => {
    if (activeHosts.get(host.campaignId) === host) {
      activeHosts.delete(host.campaignId);
    }
  };
}

/** Look up the local runtime host for a campaign, if one is registered. */
export function getActiveCoopHost(
  campaignId: string,
): CampaignMatchHost | undefined {
  return activeHosts.get(campaignId);
}

/** Test-only helper: drop every registered host. */
export function _resetActiveCoopHosts(): void {
  activeHosts.clear();
}
