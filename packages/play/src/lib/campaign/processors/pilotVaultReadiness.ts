/**
 * An applied battle outcome writes the vault pilot's career record next to the
 * roster patch (RULES.md), so it must not apply against a vault that never
 * loaded. The pilot store is not persisted: a campaign page opened after a
 * reload holds an empty vault, and applying then would move the roster and
 * lose the record for good.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import type { ICampaignDayStores } from '../campaignDayStores';

export const PILOT_VAULT_NOT_LOADED =
  'The pilot vault could not be loaded, so this battle was not applied. It stays queued; try again once the pilots load.';

/**
 * A co-op guest mirror writes nothing to the vault: its pilots are the host's
 * and it cannot save (2.3.68 W2.3).
 */
export function writesPilotVault(campaign: ICampaign): boolean {
  return campaign.coopSession?.mode !== 'guest';
}

/**
 * True while playing days would miss the pilots' records: training, ageing,
 * awards and the like pass over a pilot whose record is not there.
 */
export function daysAwaitPilotVault(
  campaign: ICampaign,
  stores: ICampaignDayStores,
): boolean {
  return (
    writesPilotVault(campaign) &&
    !stores.vault.getState().vaultLoaded &&
    stores.roster.getState().pilots.length > 0
  );
}

/**
 * Load the vault before days are played, when they need it. Null when there is
 * nothing to wait for. After a load that failed `daysAwaitPilotVault` stays true.
 */
export function loadPilotVaultForDays(
  campaign: ICampaign,
  stores: ICampaignDayStores,
): Promise<void> | null {
  return daysAwaitPilotVault(campaign, stores)
    ? stores.vault.getState().loadPilots()
    : null;
}

/**
 * True when applying `outcomes` now would miss a pilot's record: no list load
 * has applied, and a delta resolves to a roster entry whose pilot the vault
 * does not hold. A vault that loaded empty has applied a list, so it is ready;
 * one that never loaded may hold only the pilots changed on this page.
 */
export function outcomesAwaitPilotVault(
  campaign: ICampaign,
  outcomes: readonly ICombatOutcome[],
  stores: ICampaignDayStores,
): boolean {
  if (!writesPilotVault(campaign)) return false;
  const { vaultLoaded, pilots } = stores.vault.getState();
  if (vaultLoaded) return false;
  const held = new Set(pilots.map(({ id }) => id));
  const rostered = new Set(
    stores.roster.getState().pilots.map((entry) => entry.pilotId),
  );
  return outcomes.some((outcome) =>
    outcome.unitDeltas.some((delta) => {
      const pilotId = delta.pilotRef ?? delta.unitId;
      return rostered.has(pilotId) && !held.has(pilotId);
    }),
  );
}

/**
 * Load the vault before `outcomes` are applied, when they need it. Null when
 * there is nothing to wait for. A load that fails leaves the vault unloaded,
 * so `applyOutcome` refuses the outcome and it stays queued.
 */
export function loadPilotVaultFor(
  campaign: ICampaign,
  outcomes: readonly ICombatOutcome[],
  stores: ICampaignDayStores,
): Promise<void> | null {
  return outcomesAwaitPilotVault(campaign, outcomes, stores)
    ? stores.vault.getState().loadPilots()
    : null;
}
