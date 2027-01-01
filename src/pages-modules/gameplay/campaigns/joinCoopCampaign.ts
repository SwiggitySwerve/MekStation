/**
 * Joins a co-op campaign as a guest: finds the campaign behind the room code,
 * connects to it, waits for the host's state, makes the guest's copy and fills
 * it from the host's saved record.
 */
import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';
import type { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { connectCampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import {
  boundCampaignSyncTransport,
  type ICampaignSyncSeat,
  waitForSeatCampaignSnapshot,
} from '@/lib/campaign/coop/campaignSyncTransportSeat';
import {
  readCoopCampaignToken,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { LocalSeatRequestError } from '@/lib/campaign/coop/localSeatCredentialStore';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { bindGuestCampaignViews } from '@/stores/campaign/guestCampaignView';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { CampaignType } from '@/types/campaign/CampaignType';
import { readJson, sendRequest } from '@/utils/loadJson';

export const DEFAULT_COOP_FACTION_ID = CampaignType.MERCENARY;

export function defaultCoopCampaignName(roomCode: string): string {
  return `Co-op Campaign ${roomCode}`;
}

/** No campaign answers to this room code: another code has to be typed. */
export class RoomCodeError extends Error {}

/** G2-BOOT-1: the campaign identity, never match metadata, before any socket. */
async function resolveInviteIdentity(
  roomCode: string,
  wireToken: string,
): Promise<{ matchId: string; campaignId: string }> {
  const failed = 'The campaign could not be joined';
  const res = await sendRequest(
    failed,
    `/api/multiplayer/invites/${encodeURIComponent(roomCode)}?campaignIdentity=1`,
    { headers: { Authorization: `Bearer ${wireToken}` }, cache: 'no-store' },
  );
  if (res.status === 404) {
    throw new RoomCodeError(
      `No active co-op campaign with room code ${roomCode}`,
    );
  }
  const data = await readJson<Record<string, unknown>>(failed, res);
  const { matchId, campaignId, status } = data;
  if (
    typeof matchId !== 'string' ||
    !matchId ||
    typeof campaignId !== 'string' ||
    !campaignId ||
    !['lobby', 'active', 'completed'].includes(String(status))
  ) {
    throw new RoomCodeError(
      `Room code ${roomCode} did not identify a co-op campaign`,
    );
  }
  return { matchId, campaignId };
}

/**
 * Returns the id of the guest's copy of the campaign. `onSeated` runs once the
 * sign-in is stored for the match, before the connection opens. A failure
 * closes the connection this call opened, never one that replaced it.
 */
export async function joinCoopCampaign({
  store,
  roomCode,
  auth,
  signal,
  onSeated,
}: {
  readonly store: ReturnType<typeof useCampaignStore>;
  readonly roomCode: string;
  readonly auth: MultiplayerTokenState;
  readonly signal: AbortSignal;
  readonly onSeated?: (matchId: string) => void;
}): Promise<string> {
  const { playerId } = auth.token;
  const resolved = await resolveInviteIdentity(roomCode, auth.wireToken);
  const { matchId, campaignId } = resolved;
  const seat: ICampaignSyncSeat = { ...resolved, playerId, role: 'guest' };
  signal.throwIfAborted();
  const joined = readCoopCampaignToken(matchId);
  if (joined && joined.playerId !== playerId) {
    throw new LocalSeatRequestError(0, 'IDENTITY_CHANGED');
  }
  storeCoopCampaignToken({
    matchId,
    playerId,
    wireToken: auth.wireToken,
    displayName: auth.displayName,
  });
  onSeated?.(matchId);
  const transport = connectCampaignSyncTransport({
    expectedCampaignId: campaignId,
    guestViews: true,
    matchId,
    role: 'guest',
    playerId,
    wireToken: auth.wireToken,
    roomCode,
  });
  try {
    const snapshot = await waitForSeatCampaignSnapshot(seat, signal, 10_000);
    // Re-checked after the await: adopt only through the bound seat.
    const active = boundCampaignSyncTransport(seat);
    if (!active) {
      throw new Error('The co-op connection was replaced while joining');
    }
    const mirrorStore = useCampaignMirrorStore.getState();
    mirrorStore.beginMirror(
      { hostPeerId: snapshot.authorPlayerId, guestPeerId: playerId },
      playerId,
    );
    if (!mirrorStore.applySnapshot(snapshot))
      throw new Error('The guest snapshot could not be installed');
    const id = store.getState().createGuestMirrorCampaign(matchId, {
      campaignId,
      campaignName: defaultCoopCampaignName(roomCode),
      factionId: DEFAULT_COOP_FACTION_ID,
      roomCode,
      authoritativeState: snapshot.payload.state,
    });
    // The stream carries neither the name nor the House: read the host's record
    // before a page shows the copy. A failed read is tried again by the page.
    const loaded = await useCampaignPersistenceStore
      .getState()
      .loadCampaign(id);
    if (boundCampaignSyncTransport(seat) === active)
      bindGuestCampaignViews(active, false, !loaded);
    return id;
  } catch (error) {
    // Closing this transport can never close a replacement.
    transport.close();
    throw error;
  }
}
