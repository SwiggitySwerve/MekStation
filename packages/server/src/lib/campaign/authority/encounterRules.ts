/**
 * Source for ordinary local encounters. Shared and owner-bound campaigns
 * have separate authenticated routes. No query value can supply settings.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/encounter-system/spec.md
 */
import type Database from 'better-sqlite3';

import type { IEncounter } from '@/types/encounter';
import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import { legacyEncounterLaunchError } from '@/services/campaignPersistence/SoloBattleStore';
import { isHostedEncounterLink } from '@/services/encounter/HostedEncounterLink';
import { assignedCampaignIds } from '@/services/forces/ForceAssignmentCampaigns';

import { readOrdinaryCampaignRules } from './ordinaryCampaignRules';

export class EncounterRulesRefused extends Error {}

export function readEncounterRules(
  db: Database.Database,
  encounter: IEncounter,
  claimed?: string | null,
): { campaignId: string; rules: IHouseRuleReview } | undefined {
  if (isHostedEncounterLink(db, encounter.id, encounter.gameSessionId))
    throw new EncounterRulesRefused(
      'Open this mission through the campaign host.',
    );
  const solo = legacyEncounterLaunchError(db, encounter, claimed);
  if (solo) throw new EncounterRulesRefused(solo);
  const ids = new Set(
    assignedCampaignIds(
      db,
      encounter.playerForce?.forceId,
      encounter.opponentForce?.forceId,
    ),
  );
  if (encounter.campaignMeta) ids.add(encounter.campaignMeta.campaignId);
  if (ids.size > 1 || (claimed != null && !ids.has(claimed)))
    throw new EncounterRulesRefused(
      'The encounter forces belong to a different campaign. Refresh the encounter.',
    );
  const campaignId = Array.from(ids)[0];
  if (campaignId == null) return;
  if (!campaignId.trim() || campaignId !== campaignId.trim())
    throw new EncounterRulesRefused('Invalid campaign identity.');
  try {
    const rules = readOrdinaryCampaignRules(db, campaignId);
    return { campaignId, rules };
  } catch (error) {
    throw new EncounterRulesRefused(
      'Cannot verify the campaign battle rules. Have the owner confirm them, or open a shared mission through its host.',
      { cause: error },
    );
  }
}
