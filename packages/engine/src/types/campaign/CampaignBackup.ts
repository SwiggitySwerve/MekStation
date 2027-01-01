/** The backup made before an old campaign got its shared log. */
import type { IBattleCorrectionLoss } from './BattleCorrection';

export interface ICampaignBackupInfo {
  /** Its path on the computer that runs MekStation. */
  readonly file: string;
  /** Wall clock, ISO 8601. */
  readonly madeAt: string;
  /** Version of the campaign `lost` was read from. */
  readonly version: number;
  /** What going back to it takes away now. */
  readonly lost: IBattleCorrectionLoss;
}

/** What `/api/campaigns/[id]/shared-log` answers. */
export interface ICampaignBackupResponse {
  readonly backup: ICampaignBackupInfo | null;
}

/** Response header of a campaign that can get a shared log. */
export const NO_SHARED_LOG_HEADER = 'X-Campaign-Without-Log';

/**
 * Response header of a campaign whose save and log both stay as they are, and
 * whose room is closed for that. One that can still get a log has only the
 * header above.
 */
export const APART_FROM_LOG_HEADER = 'X-Campaign-Apart-From-Log';
