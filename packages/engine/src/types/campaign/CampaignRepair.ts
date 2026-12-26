/** A damaged campaign and the last good save a new campaign can start from. */
import type { IBattleCorrectionLoss } from './BattleCorrection';

/**
 * What is wrong with a campaign that takes no more changes: its saved record
 * cannot be read, its shared log was changed or lost a step, or a newer
 * MekStation saved it. The last is not damage and needs no repair.
 */
export type CampaignDamage = 'record' | 'history' | 'newer';

/** The save a repair starts from. */
export interface IRepairSave {
  /** The campaign's own record, the save before a battle, or its backup. */
  readonly source: 'record' | 'battle' | 'backup';
  /** Version of the campaign in it. */
  readonly version: number;
  /** Wall clock, ISO 8601. */
  readonly savedAt: string;
  /** Campaign day, ISO 8601. */
  readonly date: string;
  readonly lastBattle: {
    readonly missionName: string | null;
    /** Campaign day, ISO 8601. */
    readonly countedOn: string;
  } | null;
  /**
   * What the damaged campaign had more. With an unreadable record only the
   * day, the balance and the battles are known; the lists are empty then.
   */
  readonly lost: IBattleCorrectionLoss & {
    /** The verified result, even when the original total cannot be known. */
    readonly salvagePool?: number;
    readonly journalIncomplete?: boolean;
    /** Assigned designs missing from both the save and the original. */
    readonly designs?: readonly string[];
  };
}

export interface ICampaignRepairInfo {
  readonly damage: CampaignDamage;
  /** What is wrong, as a sentence. */
  readonly detail: string;
  readonly name: string;
  /** Null when no good save is left, and for a newer campaign. */
  readonly save: IRepairSave | null;
  /** The campaign an earlier repair made, as long as it exists. */
  readonly repaired: ICampaignName | null;
}

export interface ICampaignName {
  readonly campaignId: string;
  readonly name: string;
}

/** What `GET /api/campaigns/[id]/repair` answers; null for a sound campaign. */
export interface ICampaignRepairResponse {
  readonly repair: ICampaignRepairInfo | null;
}

/** Response header of a campaign that opens but takes no more changes. */
export const CAMPAIGN_DAMAGED_HEADER = 'X-Campaign-Damaged';

/** Code of the answer for a campaign whose record cannot be read. */
export const CAMPAIGN_DAMAGED_CODE = 'CAMPAIGN_DAMAGED';
