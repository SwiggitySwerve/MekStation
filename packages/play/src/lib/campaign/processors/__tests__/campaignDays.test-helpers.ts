/** Runs real campaign days: every built-in day processor, in pipeline order. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { loadStarMap } from '@/lib/starmap/starMap';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { _resetDayPipeline, getDayPipeline } from '../../dayPipeline';
import { _resetBuiltinRegistration, registerBuiltinProcessors } from '../index';

// A month start draws contract offers, which need the map.
beforeAll(loadStarMap);

export function makeRosterPilot(
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: `Pilot ${pilotId}`,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3024-01-01T00:00:00Z'),
    ...overrides,
  };
}

/** Fresh pipeline, empty vault, and exactly these pilots on the roster. */
export function resetCampaignDays(
  pilots: readonly ICampaignRosterEntry[] = [],
): void {
  _resetDayPipeline();
  _resetBuiltinRegistration();
  registerBuiltinProcessors(campaignDayStores);
  usePilotStore.setState({ pilots: [] });
  useCampaignRosterStore.setState({
    campaignId: null,
    units: [],
    pilots: [...pilots],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
}

/** Play one day, on `date` when given; throws when a processor failed. */
export function playDay(campaign: ICampaign, date?: string) {
  const result = getDayPipeline().processDay(
    date ? { ...campaign, currentDate: new Date(date) } : campaign,
  );
  if (result.failure) throw result.failure.error;
  return result;
}

export function playDays(campaign: ICampaign, count: number): ICampaign {
  let current = campaign;
  for (let day = 0; day < count; day++) current = playDay(current).campaign;
  return current;
}

export function rosterPilot(pilotId: string): ICampaignRosterEntry {
  const pilot = useCampaignRosterStore
    .getState()
    .pilots.find((entry) => entry.pilotId === pilotId);
  if (!pilot) throw new Error(`No roster pilot ${pilotId}`);
  return pilot;
}
