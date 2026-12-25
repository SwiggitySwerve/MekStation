/**
 * Post-battle reconciliation gate for a co-op host's browser: sends one
 * host-only intent through campaign sync to the server-resident host, and
 * tells the player when that host cannot be reached.
 */

import type { ICoopReconciliationResult } from '@/lib/campaign/coop/reconcileCoopBattle';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { toast } from '@/components/shared/Toast';
import { getActiveCampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import { deriveCoopBattleConsequences } from '@/lib/campaign/coop/reconcileCoopBattle';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

/**
 * Send a host campaign's newly landed combat outcome to the server-resident
 * campaign host. Guests and single-player campaigns do not reconcile here and
 * return `null`. A host without a connected host-role transport keeps its
 * outcome, shows a warning, and returns a failed result.
 */
export async function reconcileCoopOutcomeForCampaign(
  campaign: Pick<ICampaign, 'id' | 'coopSession'> | null,
  outcome: ICombatOutcome,
  designations: Readonly<Record<string, string>> = {},
): Promise<ICoopReconciliationResult | null> {
  if (!campaign?.coopSession || campaign.coopSession.mode !== 'host') {
    return null;
  }

  const matchId = getCoopMatchId(campaign.coopSession);

  try {
    const consequences = deriveCoopBattleConsequences({
      outcome,
      campaignId: campaign.id,
      playerSide: GameSide.Player,
      missionPayout: 0,
      designations,
    });
    const transport = getActiveCampaignSyncTransport(matchId);
    if (!transport || transport.role !== 'host') {
      toast({
        message:
          "The other players did not get this battle's salvage and roster changes, because the live connection is down. They may need to reload the campaign.",
        variant: 'warning',
        duration: 7000,
      });
      return {
        ok: false,
        events: [],
        error: 'live-host-connection-unavailable',
      };
    }

    transport.sendHostIntent({
      kind: 'ReconcileBattle',
      campaignId: campaign.id,
      intentId: `coop-recon-${outcome.matchId}`,
      payload: consequences,
    });
    return { ok: true, events: [] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    toast({
      message: `The other players did not get this battle's salvage and roster changes (${message}). They may need to reload the campaign.`,
      variant: 'warning',
      duration: 7000,
    });
    return {
      ok: false,
      events: [],
      error: message,
    };
  }
}
