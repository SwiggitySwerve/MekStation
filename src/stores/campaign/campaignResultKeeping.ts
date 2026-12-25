/**
 * A battle result the browser storage has no room for goes to the server, in
 * the campaign that holds it. Until the server says it has it, the result is
 * in the open page only.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { CAMPAIGN_SAVE_MAX_BYTES } from '@/lib/campaign/persistence/campaignSaveLimit';
import { hasRoomFor } from '@/stores/utils/clientSafeStorage';

import {
  battleNotFought,
  toastResultLeftBehind,
  toastResultNotStored,
  toastResultOnServerOnly,
} from './campaignStorageFull';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

/** The battles whose result a record the server returned to this page holds. */
const onServer = new Set<string>();
/** The results on their way: null once the server has it, else why it does not. */
const sending = new Map<string, Promise<string | null>>();
/** Where the player was last told a result is, so that a repeat is silent. */
const told = new Map<string, 'server' | 'nowhere'>();

export function resetResultKeeping(): void {
  onServer.clear();
  sending.clear();
  told.clear();
}

export const isResultOnServer = (matchId: string): boolean =>
  onServer.has(matchId);

/** The result on its way to the server, or undefined when it is not. */
export const resultBeingSent = (
  matchId: string,
): Promise<string | null> | undefined => sending.get(matchId);

const OTHER_CAMPAIGN = 'another campaign was opened meanwhile';

const openCampaign = () => getCampaignStoreForRoster()?.getState().campaign;

function whyNotSaved(): string {
  const { errorMessage, saveState } = useCampaignPersistenceStore.getState();
  return saveState === 'conflict'
    ? 'the campaign was changed elsewhere'
    : (errorMessage ?? 'the campaign could not be saved');
}

/**
 * Open the campaign from the server on a page that has not done so, such as a
 * battle's own address: its browser copy may be older. Null when the page has,
 * or has no campaign of its own to open; else why it could not, or null.
 */
export function openCampaignFromServer(): Promise<string | null> | null {
  const campaign = openCampaign();
  if (!campaign || campaign.coopSession?.mode === 'guest') return null;
  const { baseVersion, campaignId, loadCampaign } =
    useCampaignPersistenceStore.getState();
  if (baseVersion > 0 && campaignId === campaign.id) return null;
  return loadCampaign(campaign.id).then((opened) =>
    opened ? null : whyNotSaved(),
  );
}

/**
 * Save the open campaign on the server and return the record it then has, or
 * why it did not take it. A page that has not opened the campaign from the
 * server does that first; `opened` runs then, before the save.
 */
export async function saveOpenCampaign(
  opened: () => void = () => undefined,
): Promise<{ readonly record: SerializedCampaign } | string> {
  const campaign = openCampaign();
  if (!campaign) return 'no campaign is open';
  if (campaign.coopSession?.mode === 'guest')
    return 'the host keeps this campaign';
  const opening = openCampaignFromServer();
  if (opening) {
    const reason = await opening;
    if (openCampaign()?.id !== campaign.id) return OTHER_CAMPAIGN;
    if (reason !== null) return reason;
    opened();
  }
  const { dirty, markDirty, saveCampaign } =
    useCampaignPersistenceStore.getState();
  // So that a save that gets no answer is tried again by itself.
  if (!dirty) markDirty();
  const saved = await saveCampaign();
  return saved.status === 'saved' ? { record: saved.record } : whyNotSaved();
}

/**
 * The room kept free for the result of one battle, in characters. Measured on
 * 25 December 2026: twelve units against sixteen took 3.1 million, four against
 * six 0.9 million, nearly all of it the event log.
 */
export const RESULT_ROOM = 4_000_000;

/**
 * Why no place could take the result of a battle fought now, or null. A guest's
 * campaign is the host's to keep.
 */
export async function whyResultHasNoPlace(): Promise<string | null> {
  if (openCampaign()?.coopSession?.mode === 'guest') return null;
  if (hasRoomFor(RESULT_ROOM)) return null;
  const saved = await saveOpenCampaign();
  if (typeof saved === 'string') return battleNotFought(saved);
  const size = JSON.stringify(saved.record).length;
  return size + RESULT_ROOM > CAMPAIGN_SAVE_MAX_BYTES
    ? battleNotFought('the campaign has grown too large')
    : null;
}

const holds = ({ body }: SerializedCampaign, matchId: string): boolean =>
  (body.processedBattleIds?.includes(matchId) ||
    body.pendingBattleOutcomes?.some((one) => one.matchId === matchId)) ??
  false;

/**
 * A load that was under way can replace the campaign: then once more. Once
 * another campaign is open the result is not put there.
 */
async function send(
  matchId: string,
  queueAgain: () => void,
): Promise<string | null> {
  const id = openCampaign()?.id;
  for (let tries = 0; tries < 2; tries += 1) {
    const saved = await saveOpenCampaign(queueAgain);
    if (typeof saved !== 'string' && holds(saved.record, matchId)) {
      onServer.add(matchId);
      return null;
    }
    if (openCampaign()?.id !== id) return OTHER_CAMPAIGN;
    // A refused co-op save puts the campaign back to the one without it.
    queueAgain();
    if (typeof saved === 'string') return saved;
  }
  return 'the campaign was replaced meanwhile';
}

/**
 * Send a result that did not fit in the browser storage to the server and tell
 * the player where it is. `queueAgain` puts it back in the open campaign when
 * that was replaced; `isApplied` says that the campaign has counted it.
 */
export function sendResultToServer(
  { matchId }: ICombatOutcome,
  queueAgain: () => void,
  isApplied: () => boolean,
): void {
  if (sending.has(matchId)) return;
  const sent = send(matchId, queueAgain)
    .catch((error: unknown) => String(error))
    .then((reason) => {
      sending.delete(matchId);
      const where = reason === null ? 'server' : 'nowhere';
      if (told.get(matchId) !== where && !isApplied()) {
        if (reason === null) toastResultOnServerOnly();
        else if (reason === OTHER_CAMPAIGN) toastResultLeftBehind();
        else toastResultNotStored(reason);
      }
      told.set(matchId, where);
      return reason;
    });
  sending.set(matchId, sent);
}
