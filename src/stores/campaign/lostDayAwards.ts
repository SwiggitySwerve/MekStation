/**
 * The vault writes of a co-op day whose save got no answer.
 *
 * Such a day is taken back here although the server may have stored it. Its
 * awards and battle records are not in the campaign's record, so when the page
 * later finds that very save on the server they are put back and sent. Each
 * unanswered try at a day is kept, as any of them can be the one the server
 * took; the others go once one is found, or once the day stands here and has
 * sent its own. They are kept in memory: a page closed in between does not
 * send them.
 */
import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { IPilotAward } from '@/types/award';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPilot, IPilotBattleRecord } from '@/types/pilot';

import { usePilotStore } from '@/stores/usePilotStore';

import type { IDayAdvanceSnapshot } from './dayAdvanceSnapshot';

import { sendDayAwards } from './campaignDayCommit';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';

interface IVaultGain {
  readonly awards: readonly IPilotAward[];
  readonly records: readonly IPilotBattleRecord[];
}

interface ILostDay {
  readonly campaignId: string;
  /** The date the day started on. */
  readonly startedOn: number;
  readonly stopWaiting: () => void;
}

let lostDays: readonly ILostDay[] = [];

/** Drop the kept days of a campaign, except those started on `exceptOn`. */
export function dropLostDayAwards(campaignId: string, exceptOn?: Date): void {
  lostDays = lostDays.filter((day) => {
    if (day.campaignId !== campaignId || day.startedOn === exceptOn?.getTime())
      return true;
    day.stopWaiting();
    return false;
  });
}

/**
 * Keep what the day wrote to the vault until the campaign's record is the save
 * `sent`, then write and send it once. A kept day that started on another date
 * is over.
 */
export function keepLostDayAwards(
  sent: Pick<ICampaign, 'id' | 'updatedAt'>,
  { campaign: base, vaultPilots, appliedVaultPilots }: IDayAdvanceSnapshot,
  events: readonly IDayEvent[],
): void {
  dropLostDayAwards(sent.id, base.currentDate);
  const store = getCampaignStoreForRoster();
  const before = new Map(vaultPilots.map((pilot) => [pilot.id, pilot]));
  const gains = new Map(
    appliedVaultPilots.flatMap((pilot): [string, IVaultGain][] => {
      const gain = vaultGain(before.get(pilot.id), pilot);
      return gain ? [[pilot.id, gain]] : [];
    }),
  );
  if (!store || gains.size === 0) return;
  const stopWaiting = store.subscribe(({ campaign, dayAdvanceInFlight }) => {
    if (
      dayAdvanceInFlight ||
      campaign?.id !== sent.id ||
      campaign.updatedAt !== sent.updatedAt
    )
      return;
    dropLostDayAwards(sent.id);
    usePilotStore.setState((state) => ({
      pilots: state.pilots.map((pilot) => {
        const gain = gains.get(pilot.id);
        return gain ? withGain(pilot, gain) : pilot;
      }),
    }));
    sendDayAwards(events);
  });
  lostDays = [
    ...lostDays,
    {
      campaignId: sent.id,
      startedOn: base.currentDate.getTime(),
      stopWaiting,
    },
  ];
}

function vaultGain(
  before: IPilot | undefined,
  after: IPilot,
): IVaultGain | null {
  if (
    before?.awards === after.awards &&
    before?.battleRecords === after.battleRecords
  )
    return null;
  const awards = (after.awards ?? []).flatMap((award) => {
    const held = before?.awards?.find(
      ({ awardId }) => awardId === award.awardId,
    );
    const timesEarned = award.timesEarned - (held?.timesEarned ?? 0);
    // One battle for each time it was earned in one.
    const matchIds = award.context.matchIds?.slice(
      held?.context.matchIds?.length ?? 0,
    );
    const context = { ...award.context, ...(matchIds && { matchIds }) };
    return timesEarned > 0 ? [{ ...award, context, timesEarned }] : [];
  });
  const held = new Set(before?.battleRecords?.map(({ matchId }) => matchId));
  const records = (after.battleRecords ?? []).filter(
    ({ matchId }) => !held.has(matchId),
  );
  return awards.length || records.length ? { awards, records } : null;
}

/** `pilot`, who may have changed since the day was taken back, with its gain. */
function withGain(pilot: IPilot, { awards, records }: IVaultGain): IPilot {
  const next = [...(pilot.awards ?? [])];
  for (const award of awards) {
    const index = next.findIndex(({ awardId }) => awardId === award.awardId);
    const held = next[index];
    if (held) {
      const matchIds = [
        ...(held.context.matchIds ?? []),
        ...(award.context.matchIds ?? []),
      ];
      next[index] = {
        ...held,
        timesEarned: held.timesEarned + award.timesEarned,
        ...(matchIds.length && { context: { ...held.context, matchIds } }),
      };
    } else next.push(award);
  }
  const known = new Set(pilot.battleRecords?.map(({ matchId }) => matchId));
  const added = records.filter(({ matchId }) => !known.has(matchId));
  return {
    ...pilot,
    awards: next,
    ...(added.length && {
      battleRecords: [...(pilot.battleRecords ?? []), ...added],
    }),
  };
}
