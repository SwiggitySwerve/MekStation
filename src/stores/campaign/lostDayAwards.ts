/**
 * The vault writes of a co-op day whose save got no answer.
 *
 * Such a day is taken back here although the server may have stored it, and
 * its pilots' awards and battle records with it. The vault is then behind the
 * server, which only adds what a pilot saved from it carries
 * (updatePilotAddingRecords). So that the page has them too, the pilots are read
 * again once the page holds a later record of the campaign, and before a day is
 * computed on it. When that record is the very save, what the day wrote is put
 * back, sent and announced instead; a pilot never has it twice.
 *
 * Each unanswered try at a day is kept, as any of them can be the one the
 * server took. They are kept in memory: a page opened anew reads the pilots.
 */
import type { IDayPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';

import { withPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import { usePilotStore } from '@/stores/usePilotStore';

import type { IDayAdvanceSnapshot } from './dayAdvanceSnapshot';

import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { matchesSavedDay } from './dayAdvanceSnapshot';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

interface ILostDay {
  readonly campaignId: string;
  /** The version of the record the day started from. */
  readonly baseVersion: number;
  readonly stopWaiting: () => void;
}

let lostDays: readonly ILostDay[] = [];

/** Drop the kept days of a campaign. */
export function dropLostDayAwards(campaignId: string): void {
  lostDays = lostDays.filter((day) => {
    if (day.campaignId !== campaignId) return true;
    day.stopWaiting();
    return false;
  });
}

/**
 * Read the pilots again when the campaign's record moved on since an unanswered
 * day, which may have been what moved it. On the same record there is nothing
 * to read: the next save finds out whether the day arrived.
 */
export async function readPilotsAfterLostDay(
  campaignId: string,
): Promise<void> {
  const { baseVersion } = useCampaignPersistenceStore.getState();
  if (
    lostDays.some(
      (day) => day.campaignId === campaignId && day.baseVersion < baseVersion,
    )
  )
    await usePilotStore.getState().loadPilots();
}

/**
 * Keep the `records` of an attempt whose save, `appliedCampaign`, got no
 * answer, until the campaign's record moves on. `send` sends and announces the
 * awards of the day.
 */
export function keepLostDayAwards(
  { appliedCampaign: sent, baseVersion }: IDayAdvanceSnapshot,
  records: readonly IDayPilotRecords[],
  send: () => void,
): void {
  const store = getCampaignStoreForRoster();
  if (!store || records.length === 0) return;
  const gains = new Map(records.map((one) => [one.pilotId, one]));
  const stopWaiting = store.subscribe((state) => {
    const { campaign, cachedCampaignKey, dayAdvanceInFlight } = state;
    if (dayAdvanceInFlight || campaign?.id !== sent.id) return;
    if (matchesSavedDay(campaign, sent)) {
      dropLostDayAwards(sent.id);
      usePilotStore.setState(({ pilots }) => ({
        pilots: pilots.map((pilot) => {
          const gain = gains.get(pilot.id);
          return gain ? withPilotRecords(pilot, gain) : pilot;
        }),
      }));
      send();
    } else if ((cachedCampaignKey?.revision ?? 0) > baseVersion) {
      dropLostDayAwards(sent.id);
      void usePilotStore.getState().loadPilots();
    }
  });
  lostDays = [...lostDays, { campaignId: sent.id, baseVersion, stopWaiting }];
}
