/**
 * The vault writes of a co-op day whose save got no answer.
 *
 * Such a day is taken back here although the server may have stored it. Its
 * awards and battle records are not in the campaign's record, so when the page
 * later finds that very save on the server they are put back and sent. They
 * are kept in memory: a page closed in between does not send them.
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

/** Stops waiting for the day kept last; a newer one replaces it. */
let forget: () => void = () => undefined;

/**
 * Keep what the day wrote to the vault until the campaign's record is the save
 * `sent`, then write and send it once.
 */
export function keepLostDayAwards(
  sent: Pick<ICampaign, 'id' | 'updatedAt'>,
  { vaultPilots, appliedVaultPilots }: IDayAdvanceSnapshot,
  events: readonly IDayEvent[],
): void {
  forget();
  const store = getCampaignStoreForRoster();
  const before = new Map(vaultPilots.map((pilot) => [pilot.id, pilot]));
  const gains = new Map(
    appliedVaultPilots.flatMap((pilot): [string, IVaultGain][] => {
      const gain = vaultGain(before.get(pilot.id), pilot);
      return gain ? [[pilot.id, gain]] : [];
    }),
  );
  if (!store || gains.size === 0) return;
  forget = store.subscribe(({ campaign, dayAdvanceInFlight }) => {
    if (
      dayAdvanceInFlight ||
      campaign?.id !== sent.id ||
      campaign.updatedAt !== sent.updatedAt
    )
      return;
    forget();
    usePilotStore.setState((state) => ({
      pilots: state.pilots.map((pilot) => {
        const gain = gains.get(pilot.id);
        return gain ? withGain(pilot, gain) : pilot;
      }),
    }));
    sendDayAwards(events);
  });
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
