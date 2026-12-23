/**
 * Battle rules for a headless fast-forward battle. The runner has no
 * browser, owner token or session seat, so it fights only an ordinary
 * campaign whose committed rules this host can prove. Solo and shared
 * campaigns keep their own authenticated launch paths.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-fast-forward-api/spec.md
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import {
  isUnestablishedCampaign,
  saveOrdinaryCampaign,
} from '@/lib/campaign/authority/newCampaignRules';
import {
  OrdinaryRulesRefused,
  readOrdinaryCampaignRules,
} from '@/lib/campaign/authority/ordinaryCampaignRules';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

export { OrdinaryRulesRefused as FastForwardRulesRefused };
/** Read under one SQLite snapshot. Never defaults and never writes. */
export function readFastForwardBattleRules(
  campaignId: string,
): RecordedHouseRules {
  const db = getSQLiteService().getDatabase();
  return db
    .transaction(() => readOrdinaryCampaignRules(db, campaignId).recorded)
    .deferred();
}

/**
 * Harness initialization for a synthetic in-memory campaign: save it
 * through the ordinary create, which pins the MekStation v1 default at
 * revision 1. Refuses any id this database has seen, so an existing save
 * is never classified here.
 */
export function establishFastForwardCampaign(
  campaign: ICampaign,
): RecordedHouseRules {
  const db = getSQLiteService().getDatabase();
  if (!isUnestablishedCampaign(db, campaign.id))
    throw new OrdinaryRulesRefused(
      'Only a new campaign id can be established for fast-forward.',
    );
  const saved = saveOrdinaryCampaign(
    buildSerializedCampaign(campaign, 'fast-forward-harness', 0),
    0,
  );
  if (saved.kind !== 'ok')
    throw new OrdinaryRulesRefused(
      `The fast-forward campaign was not saved (${saved.kind}).`,
    );
  return readFastForwardBattleRules(campaign.id);
}
