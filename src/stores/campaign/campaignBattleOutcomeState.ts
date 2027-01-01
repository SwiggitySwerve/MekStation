import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { lostBattleIds } from '@/types/campaign/BattleCorrection';

import type { CampaignStore } from './useCampaignStore.types';

/** The campaign's record of battle results, waiting and applied. */
interface IBattleOutcomeLedgers {
  readonly pendingBattleOutcomes?: readonly ICombatOutcome[];
  readonly processedBattleIds?: readonly string[];
  readonly reviewedBattleIds?: Readonly<Record<string, number>>;
}

type BattleOutcomeState = Pick<
  CampaignStore,
  'pendingBattleOutcomes' | 'processedBattleIds' | 'reviewedBattleIds'
>;

export function isOutcomeApplied(
  store: IBattleOutcomeLedgers,
  campaign: ICampaign | null,
  matchId: string,
): boolean {
  return (
    (store.processedBattleIds ?? []).includes(matchId) ||
    (campaign?.processedBattleIds ?? []).includes(matchId)
  );
}

/**
 * Whether a result has nothing left to change: it was applied, or the campaign
 * went back to a save from before it, which took it off for good.
 */
export function isOutcomeDecided(
  store: IBattleOutcomeLedgers,
  campaign: ICampaign | null,
  matchId: string,
): boolean {
  return (
    isOutcomeApplied(store, campaign, matchId) ||
    (campaign !== null && lostBattleIds(campaign).includes(matchId))
  );
}

/** Callers supply only ledgers belonging to this campaign. */
export function mergeBattleOutcomeState(
  campaign: ICampaign | null,
  store: IBattleOutcomeLedgers = {},
): BattleOutcomeState {
  const embedded = campaign as (ICampaign & IBattleOutcomeLedgers) | null;
  const processedBattleIds = Array.from(
    new Set([
      ...(store.processedBattleIds ?? []),
      ...(embedded?.processedBattleIds ?? []),
    ]),
  );
  const pending = new Map(
    [
      ...(embedded?.pendingBattleOutcomes ?? []),
      ...(store.pendingBattleOutcomes ?? []),
    ].map((outcome) => [outcome.matchId, outcome] as const),
  );
  const reviewedBattleIds = { ...embedded?.reviewedBattleIds };
  for (const [matchId, timestamp] of Object.entries(
    store.reviewedBattleIds ?? {},
  )) {
    reviewedBattleIds[matchId] = Math.max(
      reviewedBattleIds[matchId] ?? timestamp,
      timestamp,
    );
  }
  return {
    pendingBattleOutcomes: [...pending.values()].filter(
      (outcome) =>
        !isOutcomeApplied({ processedBattleIds }, campaign, outcome.matchId),
    ),
    processedBattleIds,
    reviewedBattleIds,
  };
}

/** Where a campaign being installed comes from; hydrateCampaignBattleState. */
export type CampaignPendingOutcomeSource = 'merge' | 'server' | 'server-only';

/**
 * Server installs replace pending entries; processed/reviewed evidence still
 * merges. Not when `campaign` went back to correct a counted battle
 * (`battleCorrection.ts`): what this browser counted before that is undone.
 * With `server-only` nothing merges: the local copy is given up, and a battle
 * that counted only there has no effect left on the campaign.
 */
export function hydrateCampaignBattleState(
  campaign: ICampaign,
  previous?: BattleOutcomeState & { readonly campaign: ICampaign | null },
  pendingSource: CampaignPendingOutcomeSource = 'merge',
): BattleOutcomeState & Pick<CampaignStore, 'campaign' | 'outcomeApplyErrors'> {
  const corrections = (of: ICampaign) => of.battleCorrections?.length ?? 0;
  const sameCampaign =
    pendingSource !== 'server-only' &&
    previous?.campaign?.id === campaign.id &&
    corrections(campaign) <= corrections(previous.campaign)
      ? previous
      : undefined;
  const ledgers = mergeBattleOutcomeState(
    campaign,
    pendingSource === 'server' && sameCampaign
      ? { ...sameCampaign, pendingBattleOutcomes: [] }
      : sameCampaign,
  );
  return {
    ...ledgers,
    campaign: { ...campaign, ...ledgers },
    outcomeApplyErrors: {},
  };
}

/**
 * Three-way rollback: restore the baseline, keeping independent pending entries
 * that were not in the attempted write. Its processed ids may be tentative, so
 * neither the attempted nor live processed ledger can authorize application.
 * With no independent additions, retain the snapshot's original references.
 */
export function restoreBattleOutcomeState(
  before: BattleOutcomeState,
  attempted: IBattleOutcomeLedgers,
  live: IBattleOutcomeLedgers,
): BattleOutcomeState {
  const attemptedPendingIds = new Set(
    (attempted.pendingBattleOutcomes ?? []).map((outcome) => outcome.matchId),
  );
  const additions = (live.pendingBattleOutcomes ?? []).filter(
    (outcome) => !attemptedPendingIds.has(outcome.matchId),
  );
  if (additions.length === 0) {
    return {
      pendingBattleOutcomes: before.pendingBattleOutcomes,
      processedBattleIds: before.processedBattleIds,
      reviewedBattleIds: before.reviewedBattleIds,
    };
  }
  return mergeBattleOutcomeState(null, {
    ...before,
    pendingBattleOutcomes: [...before.pendingBattleOutcomes, ...additions],
  });
}
