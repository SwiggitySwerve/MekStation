/**
 * Correcting a battle the campaign has already counted: the campaign goes back
 * to its save from before the battle and takes the corrected result. The rules
 * are in `packages/play/src/lib/campaign/battle/battleCorrection.ts`.
 */
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

export type BattleWinner = ICombatOutcome['report']['winner'];

/**
 * How a unit really came out. `spared` is a company unit that leaves the
 * battle as it entered it, or an enemy that was not destroyed.
 */
export type CorrectedUnitFate = 'spared' | 'destroyed';

/** What the game master changes; anything left out stays as recorded. */
export interface IBattleCorrection {
  readonly winner?: BattleWinner;
  /** By the battle's unit id. */
  readonly units?: Readonly<Record<string, CorrectedUnitFate>>;
  /** Hits on the pilot at the end of the battle, 0 to 6; 6 is dead. */
  readonly pilotHits?: Readonly<Record<string, number>>;
}

/** The part of a result everybody may compare: before and after. */
export interface IBattleResultSummary {
  readonly winner: BattleWinner;
  readonly companyUnitsDestroyed: number;
  readonly enemyUnitsDestroyed: number;
  readonly pilotsKilled: number;
}

/** What going back to the save before the battle takes away. */
export interface IBattleCorrectionLoss {
  /** The campaign day of the save and the day that is left, ISO 8601. */
  readonly backTo: string;
  readonly from: string;
  /** Other battles counted since, which stop counting. */
  readonly battleIds: readonly string[];
  /** Battles counted together with this one, which count again unchanged. */
  readonly recountedBattleIds: readonly string[];
  /** Balance after going back, less the balance now. */
  readonly balanceChange: number;
  readonly transactions: number;
  /** Names of what joined since and is gone again. */
  readonly pilots: readonly string[];
  readonly units: readonly string[];
  readonly missions: readonly string[];
}

/** One correction, kept on the campaign for every player to see. */
export interface IBattleCorrectionRecord {
  readonly matchId: string;
  /** Wall clock, ISO 8601. */
  readonly correctedAt: string;
  readonly reason: string;
  readonly before: IBattleResultSummary;
  readonly after: IBattleResultSummary;
  readonly lost: IBattleCorrectionLoss;
}

/** Going back to the campaign's backup, kept beside the corrections. */
export interface IBackupRestoreRecord {
  /** Wall clock, ISO 8601. */
  readonly correctedAt: string;
  readonly lost: IBattleCorrectionLoss;
  /** The damaged campaign this one was made from, when it is a repair. */
  readonly repairOf?: { readonly campaignId: string; readonly name: string };
}

/** Each time the campaign went back to an earlier save. */
export type CampaignGoneBack = IBattleCorrectionRecord | IBackupRestoreRecord;

/**
 * The battles that corrections took off the campaign. They are over and count
 * for nothing, so neither their match nor their encounter is opened again.
 */
export function lostBattleIds(campaign: {
  readonly battleCorrections?: readonly CampaignGoneBack[];
}): readonly string[] {
  return (campaign.battleCorrections ?? []).flatMap(
    ({ lost }) => lost.battleIds,
  );
}

/** A unit of the battle, as the game master corrects it. */
export interface ICorrectableUnit {
  readonly unitId: string;
  readonly name: string;
  readonly company: boolean;
  readonly destroyed: boolean;
  /** Its condition before the battle is known. */
  readonly canSpare: boolean;
  readonly pilotName: string | null;
  readonly pilotHits: number;
  /** Hits the pilot brought into the battle. */
  readonly pilotHitsBefore: number;
}

export interface ICorrectableBattle {
  readonly matchId: string;
  /** Campaign day it counted on, ISO 8601. */
  readonly countedOn: string;
  readonly missionName: string | null;
  readonly result: IBattleResultSummary;
  readonly units: readonly ICorrectableUnit[];
  readonly lost: IBattleCorrectionLoss;
}

/** What `GET /api/campaigns/[id]/battle-corrections` answers. */
export interface ICorrectableBattlesResponse {
  /** Version of the campaign the battles were read from. */
  readonly version: number;
  /** The newest first. */
  readonly battles: readonly ICorrectableBattle[];
}
