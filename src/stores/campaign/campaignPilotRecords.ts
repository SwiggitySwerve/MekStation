/**
 * Brings the pilot records up to date with the open campaign: a recruit gets
 * a record, what each pilot earned here joins the one total they spend from,
 * and bought implants and a veteran's ability become theirs. The server adds each of these
 * once
 * (`packages/server/src/services/pilots/campaignPilotRecords.ts`), so this can
 * run after every saved day, on every visit and again after a failure.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot';

import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import { isSoldImplant } from '@/lib/spa/catalog/implantPrices';
import { isVeteranAbility } from '@/lib/spa/random';
import { usePilotSelector, usePilotStore } from '@/stores/usePilotStore';
import { logger } from '@/utils/logger';

import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { useCampaignRosterStore } from './useCampaignRosterStore';

const REQUEST_TIMEOUT_MS = 15_000;

/**
 * The last roster the server took, so an unchanged one is not sent again. It
 * is once more after a corrected battle, which took the experience back.
 */
let lastSent = '';
/** The request being answered, and the one call waiting for its turn. */
let running: Promise<boolean> = Promise.resolve(true);
let waiting: Promise<boolean> | null = null;

/**
 * Send the open campaign's roster and show the pilots it changed. False when
 * it did not arrive; nothing is lost, because the counts stay on the roster
 * and the next call sends them. A co-op guest sends nothing: the host owns
 * the campaign. One request runs at a time; calls made while it runs share
 * the next one, which reads the roster as it is by then.
 */
export function syncCampaignPilotRecords(): Promise<boolean> {
  waiting ??= running.then(() => {
    waiting = null;
    running = sendRoster();
    return running;
  });
  return waiting;
}

async function sendRoster(): Promise<boolean> {
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  const roster = useCampaignRosterStore.getState();
  if (
    !campaign ||
    roster.campaignId !== campaign.id ||
    campaign.coopSession?.mode === 'guest'
  )
    return true;
  const records = campaignPilotRecords(campaign.id, roster.pilots);
  const pilots = records.pilots.filter(
    ({ earned, unspent, recruit, implants, veteranAbility }) =>
      earned > 0 ||
      unspent > 0 ||
      recruit ||
      implants?.length ||
      veteranAbility,
  );
  const body = JSON.stringify({ ...records, pilots });
  const sent = `${campaign.battleCorrections?.length ?? 0} ${body}`;
  if (pilots.length === 0 || sent === lastSent) return true;
  try {
    const response = await fetch('/api/pilots/campaign-roster', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const answer = (await response.json()) as { pilots?: readonly IPilot[] };
    lastSent = sent;
    showChangedPilots(answer.pilots ?? []);
    return true;
  } catch (error) {
    logger.warn('Pilot records were not updated from the campaign', { error });
    return false;
  }
}

/**
 * Take over the experience and new abilities of known pilots and add recruits.
 * The rest of a known pilot stays: it may hold awards or records that are not
 * saved yet.
 */
function showChangedPilots(changed: readonly IPilot[]): void {
  if (changed.length === 0) return;
  const byId = new Map(changed.map((pilot) => [pilot.id, pilot]));
  usePilotStore.setState(({ pilots }) => {
    const known = pilots.map((pilot) => {
      const update = byId.get(pilot.id);
      byId.delete(pilot.id);
      return update?.career
        ? {
            ...pilot,
            abilities: [
              ...pilot.abilities,
              ...update.abilities.filter(
                ({ abilityId }) =>
                  (isSoldImplant(abilityId) || isVeteranAbility(abilityId)) &&
                  !pilot.abilities.some((own) => own.abilityId === abilityId),
              ),
            ],
            career: {
              ...(pilot.career ?? update.career),
              xp: update.career.xp,
              totalXpEarned: update.career.totalXpEarned,
            },
          }
        : pilot;
    });
    return { pilots: [...known, ...Array.from(byId.values())] };
  });
}

/** Forget what was sent (test isolation only). */
export function resetCampaignPilotRecordsForTests(): void {
  lastSent = '';
  running = Promise.resolve(true);
  waiting = null;
}

/** What a rostered pilot can spend: their own total, once it is loaded. */
export function useSpendableXp(
  entry: Pick<ICampaignRosterEntry, 'pilotId' | 'xp'>,
): number {
  return usePilotSelector(
    ({ pilots }) =>
      pilots.find((pilot) => pilot.id === entry.pilotId)?.career?.xp ??
      entry.xp,
  );
}
