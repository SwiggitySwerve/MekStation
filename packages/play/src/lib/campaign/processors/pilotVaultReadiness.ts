/**
 * An applied battle outcome writes the vault pilot's career record next to the
 * roster patch (RULES.md), so it must not apply against a vault that never
 * loaded. The pilot store is not persisted: a campaign page opened after a
 * reload holds an empty vault, and applying then would move the roster and
 * lose the record for good (review F1, row 2.3.13 PR3a round 2).
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';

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
 * True when applying `outcomes` now would read a vault that never loaded: no
 * list load has applied, the vault is empty, and a delta resolves to a roster
 * entry. A vault that loaded empty has applied a list, so it is ready; a vault
 * holding pilots got them from a load, which replaces the whole list.
 */
export function outcomesAwaitPilotVault(
  campaign: ICampaign,
  outcomes: readonly ICombatOutcome[],
): boolean {
  if (!writesPilotVault(campaign)) return false;
  const { vaultLoaded, pilots } = usePilotStore.getState();
  if (vaultLoaded || pilots.length > 0) return false;
  const rostered = new Set(
    useCampaignRosterStore.getState().pilots.map((entry) => entry.pilotId),
  );
  return outcomes.some((outcome) =>
    outcome.unitDeltas.some((delta) =>
      rostered.has(delta.pilotRef ?? delta.unitId),
    ),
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
): Promise<void> | null {
  return outcomesAwaitPilotVault(campaign, outcomes)
    ? usePilotStore.getState().loadPilots()
    : null;
}
