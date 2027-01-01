/**
 * A battle result the browser storage has no room for goes to the server, in
 * the campaign that holds it. Until the server says it has it, the result is
 * in the open page only.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { CAMPAIGN_SAVE_MAX_BYTES } from '@/lib/campaign/persistence/campaignSaveLimit';
import { hasRoomFor } from '@/stores/utils/clientSafeStorage';

import { reportsRefusedWrites } from './campaignOnlyHere';
import {
  battleNotFought,
  toastResultLeftBehind,
  toastResultNotStored,
  toastResultOnServerOnly,
} from './campaignStorageFull';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { whileOpen } from './campaignVisit';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

/**
 * A result belongs to one visit. The first offer and a retry after a refusal
 * start one send. Repeated offers share its answer. Only that send may settle
 * the result, and only a record that holds it confirms it.
 */
type ResultDelivery =
  | { readonly phase: 'sending'; readonly answer: Promise<string | null> }
  | { readonly phase: 'confirmed' | 'refused' };

interface IResultVisit {
  readonly here: () => boolean;
  readonly results: Map<string, ResultDelivery>;
}

let visit: IResultVisit | undefined;

function currentVisit(): IResultVisit {
  if (!visit?.here()) visit = { here: whileOpen(), results: new Map() };
  return visit;
}

export function resetResultKeeping(): void {
  visit = undefined;
}

export const isResultOnServer = (matchId: string): boolean =>
  currentVisit().results.get(matchId)?.phase === 'confirmed';

/** The result on its way to the server, or undefined when it is not. */
export function resultBeingSent(
  matchId: string,
): Promise<string | null> | undefined {
  const result = currentVisit().results.get(matchId);
  return result?.phase === 'sending' ? result.answer : undefined;
}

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
  current: () => boolean = whileOpen(),
): Promise<{ readonly record: SerializedCampaign } | string> {
  const campaign = openCampaign();
  if (!campaign) return 'no campaign is open';
  if (campaign.coopSession?.mode === 'guest')
    return 'the host keeps this campaign';
  const opening = openCampaignFromServer();
  if (opening) {
    const reason = await opening;
    if (!current() || openCampaign()?.id !== campaign.id) return OTHER_CAMPAIGN;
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
  current: () => boolean,
): Promise<string | null> {
  const id = openCampaign()?.id;
  for (let tries = 0; tries < 2; tries += 1) {
    if (!current()) return OTHER_CAMPAIGN;
    const saved = await saveOpenCampaign(queueAgain, current);
    if (
      typeof saved !== 'string' &&
      saved.record.campaignId === id &&
      holds(saved.record, matchId)
    ) {
      return null;
    }
    if (!current()) return OTHER_CAMPAIGN;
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
  const owner = currentVisit();
  const previous = owner.results.get(matchId);
  if (previous?.phase === 'sending' || previous?.phase === 'confirmed') return;
  const id = openCampaign()?.id;
  const current = (): boolean =>
    owner === visit && owner.here() && owner.results.get(matchId) === attempt;
  // Register before a save can notify another subscriber. Start the save in
  // the same turn so a manual Save can wait for it.
  let finish!: (reason: string | null) => void;
  const answer = new Promise<string | null>((resolve) => {
    finish = resolve;
  });
  const attempt: ResultDelivery = { phase: 'sending', answer };
  const reported = reportsRefusedWrites();
  owner.results.set(matchId, attempt);
  void send(matchId, queueAgain, current)
    .catch((error: unknown) => String(error))
    .then((reason) => {
      finish(reason);
      if (!current()) {
        if (reason !== null && openCampaign()?.id !== id)
          toastResultLeftBehind();
        reported();
        return;
      }
      const phase = reason === null ? 'confirmed' : 'refused';
      owner.results.set(matchId, { phase });
      if (previous?.phase !== phase && !isApplied()) {
        if (reason === null) toastResultOnServerOnly();
        else toastResultNotStored(reason);
      }
      reported(reason !== null);
    });
}
