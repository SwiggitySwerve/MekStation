/**
 * Starting and stopping the co-op session of the campaign that is open in
 * this browser. The server owns the session; these change it there first and
 * the campaign's own record second, so a browser that dies in between finds
 * out from the server and catches up (leaveEndedCoopSession).
 */

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { toast } from '@/components/shared/Toast';
import { getActiveCampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import {
  clearCoopCampaignToken,
  readCoopCampaignToken,
  readHostedCoopMatch,
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  COOP_ROOM_IN_USE,
  END_ONLY_UNUSED_HEADER,
} from '@/lib/campaign/coop/coopParticipants';
import { markCoopSessionEnded } from '@/lib/campaign/coop/coopSessionEnded';
import { createCoopCampaignMatch } from '@/lib/campaign/coop/createCoopCampaignMatch';
import { shareRenewedHostSession } from '@/lib/campaign/coop/hostSessionHandover';
import {
  mintCoopCredential,
  rememberCoopCredential,
  type CoopCredentialChoice,
  type IMintedCoopCredential,
} from '@/lib/campaign/coop/localSeatCredentialStore';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { ensureNoPassword } from '@/stores/useIdentityStore';
import {
  createHostCoopSession,
  getCoopMatchId,
} from '@/types/campaign/CoopSession';

import { tellCampaignLeft, whileOpen } from './campaignVisit';
import {
  coopRecordAuthHeaders,
  readServerCopy,
  useCampaignPersistenceStore,
  type CampaignPersistenceSaveResult,
} from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Close the open campaign in this browser. Its saved record is untouched. */
export function clearLiveCampaign(): void {
  getCampaignStore().setState({
    campaign: null,
    forcesStore: null,
    missionsStore: null,
    pendingBattleOutcomes: [],
    processedBattleIds: [],
    reviewedBattleIds: {},
    outcomeApplyErrors: {},
    activityLog: [],
  });
  useCampaignPersistenceStore.getState().reset();
}

/** A co-op action can go on only after a confirmed save. */
function requireSaved(saved: CampaignPersistenceSaveResult): void {
  if (saved.status === 'saved') return;
  throw new Error(
    saved.status === 'error'
      ? `The campaign could not be saved first: ${saved.errorMessage}`
      : 'The campaign could not be saved first. Check its save status, then try again.',
  );
}

/** A co-op session on the server. */
interface ICoopRoom {
  readonly matchId: string;
  readonly roomCode?: string;
}

/**
 * The open session that refused the last save of `campaignId`, if the server
 * says that `auth` hosts it: it was created, but its answer was lost.
 */
async function findOwnRoom(
  campaignId: string,
  matchId: string,
  auth: IMintedCoopCredential,
): Promise<ICoopRoom | undefined> {
  const response = await fetch(
    `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
    {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${auth.wireToken}` },
    },
  ).catch(() => null);
  const body = (await response?.json().catch(() => null)) as {
    meta?: Partial<IMatchMeta>;
  } | null;
  const meta = response?.ok ? body?.meta : undefined;
  return meta?.matchId === matchId &&
    meta.hostPlayerId === auth.token.playerId &&
    meta.coopCampaign?.campaignId === campaignId &&
    !meta.coopSessionEndedAt
    ? { matchId, roomCode: meta.roomCode }
    : undefined;
}

/**
 * Save the open campaign so that `auth` can host it. Returns the session they
 * already have open for it, if there is one.
 */
async function saveToHost(
  auth: IMintedCoopCredential,
  isOpen: () => boolean,
): Promise<ICoopRoom | undefined> {
  const saved = await useCampaignPersistenceStore.getState().saveCampaign();
  const refusal = saved.status === 'error' ? saved.refusal : undefined;
  const id = getCampaignStore().getState().campaign?.id;
  if (
    isOpen() &&
    id &&
    refusal?.code === 'HOST_SESSION_REQUIRED' &&
    refusal.matchId
  ) {
    const own = await findOwnRoom(id, refusal.matchId, auth);
    if (own && isOpen()) {
      // Save any edits before naming the session. A refused co-op save
      // otherwise rolls them back with the session.
      requireSaved(
        await useCampaignPersistenceStore
          .getState()
          .saveCampaign({ hostToken: auth.wireToken }),
      );
      return own;
    }
  }
  requireSaved(saved);
  return undefined;
}

function storeHostToken(matchId: string, auth: IMintedCoopCredential): void {
  storeCoopCampaignToken({
    matchId,
    playerId: auth.token.playerId,
    wireToken: auth.wireToken,
    displayName: auth.displayName,
  });
  rememberCoopCredential(matchId, 'primary', auth.token.playerId);
  // The host's other windows still hold the sign-in this one replaces.
  shareRenewedHostSession(matchId);
}

/**
 * Sign in for co-op as `choice` with the `typed` password, or without one when
 * this device's identity has none. Throws `missing` when one is needed.
 */
export async function signInToCoop(
  choice: CoopCredentialChoice,
  typed: string,
  missing = 'Enter your vault password.',
): Promise<IMintedCoopCredential> {
  if (choice !== 'primary' && !typed) throw new Error(missing);
  return mintCoopCredential(choice, typed || (await ensureNoPassword(missing)));
}

/** Whether this window holds no sign-in for the `matchId` it hosts. */
export function needsHostSignIn(matchId: string | undefined): boolean {
  return matchId !== undefined && readCoopCampaignToken(matchId) === null;
}

/**
 * Sign the host of the open campaign in again in this window. Throws the
 * reason, with nothing stored, when the password is refused or belongs to a
 * player who does not host this session.
 */
export async function signInAsHost(password: string): Promise<void> {
  const matchId = getCoopMatchId(
    getCampaignStore().getState().campaign?.coopSession,
  );
  if (!matchId) return;
  const auth = await signInToCoop('primary', password);
  if (auth.token.playerId !== readHostedCoopMatch(matchId)) {
    throw new Error(
      'This session was started by another player, who has to sign in here.',
    );
  }
  storeHostToken(matchId, auth);
}

/**
 * End the co-op session this browser hosts: save unsaved edits, then ask the
 * server, then let every open window react (leaveEndedCoopSession). Throws
 * the reason, with the session still open, when the save or the server
 * refuses. The host is signed in again, with `password` if they have one,
 * when their sign-in is gone.
 */
export async function endHostedCoopSession(password: string): Promise<void> {
  const campaign = getCampaignStore().getState().campaign;
  const matchId = getCoopMatchId(campaign?.coopSession);
  if (!campaign || !matchId) return;
  if (password || needsHostSignIn(matchId))
    storeHostToken(matchId, await signInToCoop('primary', password));
  if (useCampaignPersistenceStore.getState().dirty)
    requireSaved(await useCampaignPersistenceStore.getState().saveCampaign());
  const response = await requestEnd(matchId, coopRecordAuthHeaders(campaign));
  if (response.status === 401) {
    clearCoopCampaignToken(matchId);
    throw new Error(
      'Your co-op sign-in has run out. Sign in by ending the session again.',
    );
  }
  // 404: the server no longer knows the session, so it is over there too.
  if (!response.ok && response.status !== 404) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(body?.error ?? `The server answered ${response.status}.`);
  }
  markCoopSessionEnded(matchId);
}

function requestEnd(
  matchId: string,
  headers: Record<string, string>,
): Promise<Response> {
  return fetch(`/api/multiplayer/matches/${encodeURIComponent(matchId)}`, {
    method: 'DELETE',
    headers,
  });
}

/** How long the server may still count this window's own closed connection. */
const OWN_CONNECTION_WAITS_MS = [100, 400, 1000];

/**
 * The room was created, but this window could not put it on its campaign. End
 * it unless the server finds it in use: then it stays, with its sign-in, and
 * this throws.
 */
export async function endUnattachedCoopSession(
  matchId: string,
  wireToken: string,
): Promise<void> {
  const end = () =>
    requestEnd(matchId, {
      Authorization: `Bearer ${wireToken}`,
      [END_ONLY_UNUSED_HEADER]: '1',
    });
  // The page connects as soon as its campaign names the room, saved or not.
  const own = getActiveCampaignSyncTransport(matchId);
  own?.close();
  let response = await end();
  for (const wait of own ? OWN_CONNECTION_WAITS_MS : []) {
    if (response.status !== 409) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    response = await end();
  }
  if (response.status === 409) throw new Error(COOP_ROOM_IN_USE);
  if (!response.ok && response.status !== 404)
    throw new Error(
      `The new co-op room could not be closed (error ${response.status}).`,
    );
  clearCoopCampaignToken(matchId);
}

/**
 * Let go of `matchId` in this browser once the server says it ended. The
 * host keeps the campaign, now without a session; a guest's copy was only a
 * view of the host's, so it is closed. Does nothing when the open campaign
 * is not in that session.
 */
export async function leaveEndedCoopSession(matchId: string): Promise<void> {
  const store = getCampaignStore();
  const session = store.getState().campaign?.coopSession;
  if (getCoopMatchId(session) !== matchId) return;
  getActiveCampaignSyncTransport(matchId)?.close();
  clearCoopCampaignToken(matchId);
  if (session?.mode === 'guest') {
    // The tab's one mirror may by now be that of another campaign it follows.
    const mirror = useCampaignMirrorStore.getState();
    if (mirror.campaign?.campaignId === store.getState().campaign?.id)
      mirror.reset();
    clearLiveCampaign();
    return;
  }
  const persistence = useCampaignPersistenceStore;
  const hadEdits = persistence.getState().dirty;
  const isOpen = whileOpen();
  await store.getState().updateCampaign({ coopSession: undefined });
  const saved = await persistence.getState().saveCampaign();
  // The conflict held now can be the one of a campaign opened meanwhile.
  if (saved.status !== 'conflict' || hadEdits || !isOpen()) return;
  // Another window of the host saved first. Nothing here is unsaved but the
  // session's end, so take that version, and end the session in it if need be.
  await persistence.getState().resolveConflictTakeServer();
  const taken = store.getState().campaign?.coopSession;
  if (getCoopMatchId(taken) !== matchId) return;
  await store.getState().updateCampaign({ coopSession: undefined });
  await persistence.getState().saveCampaign();
}

/** A lost answer is not permission to close a potentially attached room. */
export async function checkRoomAttachment(
  campaignId: string,
  matchId: string,
): Promise<void> {
  const record = await readServerCopy(campaignId);
  if (getCoopMatchId(record?.body.coopSession) === matchId) return;
  const message =
    'Could not confirm the new co-op session. Reopen that campaign and check before hosting again.';
  toast({ variant: 'warning', message, duration: 7000 });
  throw new Error(message);
}

/**
 * Host the open single-player campaign in a new co-op session, or in the one
 * its player already has open. Throws the reason when any step fails. The
 * campaign is then still single-player, unless its last save got no answer.
 */
export async function hostOpenCampaign(password: string): Promise<void> {
  const store = getCampaignStore();
  const isOpen = whileOpen();
  const auth = await signInToCoop('primary', password);
  const own = isOpen()
    ? await saveToHost(auth, isOpen).catch((error: unknown) => {
        if (isOpen()) throw error;
        return undefined;
      })
    : undefined;
  if (!isOpen()) throw new Error(tellCampaignLeft());
  const campaign = store.getState().campaign;
  if (!campaign) throw new Error('No campaign is open.');
  const { matchId, roomCode } =
    own ??
    (await createCoopCampaignMatch(
      campaign,
      useCampaignRosterStore.getState().units,
      auth,
    ));
  if (own) rememberHostedCoopMatch(matchId, auth.token.playerId);
  storeHostToken(matchId, auth);
  if (isOpen()) {
    const saved = await store.getState().updateCampaign({
      coopSession: createHostCoopSession(roomCode, matchId),
    });
    if (saved?.unconfirmed) return checkRoomAttachment(campaign.id, matchId);
    // The server can have attached the room before the player left. The
    // campaign open now cannot tell us whether that save succeeded. The one
    // still open can: a later saved version may no longer name the room.
    if (saved?.committed && !isOpen()) return;
  }
  // updateCampaign takes the session back off when its save is refused.
  if (getCoopMatchId(store.getState().campaign?.coopSession) !== matchId) {
    // Others may be in a session that was open before.
    if (!own) await endUnattachedCoopSession(matchId, auth.wireToken);
    throw new Error(
      isOpen()
        ? 'The campaign could not be saved with its new session.'
        : tellCampaignLeft(),
    );
  }
}
