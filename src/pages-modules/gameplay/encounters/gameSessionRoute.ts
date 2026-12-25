import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';

/** What ties a launched battle to its campaign, contract and mission. */
export interface IPreBattleLaunchLinkage extends IBattleLaunchLinkage {
  readonly missionId?: string | null;
}

export function nonEmpty(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : null;
}

/** The page of a battle; a campaign's battle names its campaign and mission. */
export function buildGameSessionRoute(
  sessionId: string,
  linkage?: IPreBattleLaunchLinkage,
): string {
  const campaignId = nonEmpty(linkage?.campaignId);
  const missionId =
    nonEmpty(linkage?.missionId) ??
    nonEmpty(linkage?.contractId) ??
    nonEmpty(linkage?.scenarioId);
  if (!campaignId || !missionId) {
    return `/gameplay/games/${sessionId}`;
  }

  const params = new URLSearchParams({
    campaignId,
    missionId,
  });
  return `/gameplay/games/${sessionId}?${params.toString()}`;
}
