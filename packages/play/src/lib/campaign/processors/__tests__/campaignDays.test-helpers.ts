/** Runs real campaign days: every built-in day processor, in pipeline order. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { loadStarMap } from '@/lib/starmap/starMap';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { _resetDayPipeline, getDayPipeline } from '../../dayPipeline';
import { _resetBuiltinRegistration, registerBuiltinProcessors } from '../index';
import { makeRosterPilot } from './rosterPilot.test-helpers';

export { makeRosterPilot };

// A month start draws contract offers, which need the map.
beforeAll(loadStarMap);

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
