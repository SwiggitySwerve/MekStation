import type { CampaignSaveSnapshot } from '@/stores/campaign/campaignSaveState';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { CoopSessionMode } from '@/types/campaign/CoopSession';

import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';

import type { CampaignMissionHistoryItem } from './CampaignDashboardPage.types';

/** The header and save card agree on when a host needs to save by hand. */
export function pendingSaveAction(
  mode: CoopSessionMode | undefined,
  { dirty, saveState }: Pick<CampaignSaveSnapshot, 'dirty' | 'saveState'>,
): 'manual' | 'automatic' | null {
  if (!dirty || saveState !== 'idle' || mode === 'guest') return null;
  return mode === 'host' ? 'manual' : 'automatic';
}

/**
 * How many missions are over: those of the roster's history with a result,
 * and the campaign's missions and contracts with a final status. Generated
 * missions are kept in both, so each id counts once.
 */
export function finishedMissionCount(
  history: readonly CampaignMissionHistoryItem[],
  missions: ICampaign['missions'] | undefined,
): number {
  const ids = new Set(
    history.filter((m) => m.result !== 'pending').map((m) => m.id),
  );
  missions?.forEach((mission, id) => {
    if (isTerminalMissionStatus(mission.status)) ids.add(id);
  });
  return ids.size;
}

export function getMissionResultBadge(
  result: CampaignMissionHistoryItem['result'],
): 'success' | 'red' | 'warning' | 'muted' {
  switch (result) {
    case 'victory':
      return 'success';
    case 'defeat':
      return 'red';
    case 'draw':
      return 'warning';
    default:
      return 'muted';
  }
}
