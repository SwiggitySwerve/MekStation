/** Application of the host's scoped stream to the guest's open campaign. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { replacesCampaignHistory } from '@/lib/campaign/coop/campaignAuthoritativeFold';
import { projectForceCommand } from '@/lib/campaign/coop/campaignAuthoritativeState';
import {
  campaignEventFromMessage,
  isGuestOpeningSnapshot,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  hasCoopAccessEnded,
  hasCoopSessionEnded,
} from '@/lib/campaign/coop/coopSessionEnded';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

import {
  projectStateOntoCampaignStore,
  readGuestCampaignAgain,
} from './coopCampaignProjection';
import { applyBattleResult } from './guestBattleResult';
import { deferGuestRecord } from './guestRecordDue';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Whether the host's forces, or the units in them, differ from these. */
function forcesDiffer(
  forces: ICampaign['forces'],
  forceUnits: ICampaignAuthoritativeState['forceUnits'],
): boolean {
  const told = Object.entries(forceUnits ?? {});
  // A checkpoint from before forces were shared says nothing about them.
  if (told.length === 0) return false;
  return (
    told.length !== forces.size ||
    told.some(([id, unitIds]) => {
      const held = forces.get(id)?.unitIds;
      return (
        held?.length !== unitIds.length ||
        unitIds.some((unitId) => !held.includes(unitId))
      );
    })
  );
}

/** Whether the host's commanders or companies differ from these. */
function commandDiffers(
  forces: ICampaign['forces'],
  told: ICampaignAuthoritativeState['forceCommand'],
): boolean {
  // A state that does not carry command says nothing about it.
  if (!told) return false;
  const held = projectForceCommand(forces);
  return Object.keys({ ...held, ...told }).some(
    (id) =>
      held[id]?.commanderId !== told[id]?.commanderId ||
      held[id]?.parentForceId !== told[id]?.parentForceId,
  );
}

export function guestForcesDiffer(
  held: ICampaign['forces'],
  state: ICampaignAuthoritativeState,
): boolean {
  return (
    forcesDiffer(held, state.forceUnits) ||
    commandDiffers(held, state.forceCommand)
  );
}

function sameGuest({
  playerId,
  matchId,
  role,
}: ICampaignSyncTransport): boolean {
  return (
    role === 'guest' &&
    readCoopCampaignToken(matchId)?.playerId === playerId &&
    !hasCoopAccessEnded(matchId) &&
    !hasCoopSessionEnded(matchId)
  );
}

function showingGuest({
  campaignId,
  matchId,
}: ICampaignSyncTransport): boolean {
  const campaign = getCampaignStore().getState().campaign;
  return (
    campaign?.id === campaignId &&
    campaign?.coopSession?.mode === 'guest' &&
    getCoopMatchId(campaign.coopSession) === matchId
  );
}

/** Pages that also show repairs, salvage or parts need the saved record on every change. */
const recordPages = new WeakMap<ICampaignSyncTransport, number>();
const recordsReadByView = new WeakSet<ICampaignAuthoritativeState>();

export function guestViewReadsRecord(
  state: ICampaignAuthoritativeState,
): boolean {
  return recordsReadByView.has(state);
}

export function bindGuestCampaignViews(
  transport: ICampaignSyncTransport,
  needsRecord = false,
  readOwed = false,
): () => void {
  if (needsRecord)
    recordPages.set(transport, (recordPages.get(transport) ?? 0) + 1);
  transport.installGuestViewApplier?.(async (message) => {
    if (!transport.campaignId || !sameGuest(transport)) return false;
    const showing = showingGuest(transport);
    const mirror = useCampaignMirrorStore.getState();
    // While another campaign is open, only this seat's own mirror may advance,
    // and only the opening of a verified connection may start it. The saved
    // campaign must be re-read before it is shown.
    if (
      !showing &&
      !isGuestOpeningSnapshot(message) &&
      (mirror.localPeerId !== transport.playerId ||
        mirror.campaign?.campaignId !== transport.campaignId)
    )
      return false;
    const result = applyGuestCampaignMessage(
      transport.campaignId,
      transport.playerId,
      message,
      readOwed || recordPages.has(transport),
      !showing,
    );
    // The route that requested a saved read can unmount before it finishes.
    // A failed read stays due until this view is retried or deferred.
    if (typeof result !== 'boolean') readOwed = true;
    if (!(await result) || !sameGuest(transport)) return false;
    if (!showing || !showingGuest(transport))
      deferGuestRecord(transport.campaignId, transport.matchId);
    readOwed = false;
    return true;
  });
  return () => {
    if (!needsRecord) return;
    const remaining = (recordPages.get(transport) ?? 1) - 1;
    if (remaining > 0) recordPages.set(transport, remaining);
    else recordPages.delete(transport);
  };
}

/** A receipt covers both the mirror and any change held only in the saved record. */
export function applyGuestCampaignMessage(
  campaignId: string,
  playerId: string,
  message: IServerMessage,
  needsRecord = false,
  mirrorOnly = false,
): boolean | Promise<boolean> {
  if (message.kind === 'CampaignForcesChanged')
    return mirrorOnly || readGuestCampaignAgain(campaignId);
  const event = campaignEventFromMessage(message);
  const store = getCampaignStore();
  const campaign = store.getState().campaign;
  if (
    !event ||
    event.campaignId !== campaignId ||
    (!mirrorOnly && campaign?.id !== campaignId)
  )
    return false;
  const mirror = useCampaignMirrorStore.getState();
  const tagged = 'viewId' in message && !!message.viewId;
  if (event.type === 'CampaignSnapshotPublished') {
    if (
      !mirror.peers ||
      (tagged &&
        (mirror.localPeerId !== playerId ||
          mirror.campaign?.campaignId !== campaignId))
    ) {
      mirror.beginMirror(
        { hostPeerId: event.authorPlayerId, guestPeerId: playerId },
        playerId,
      );
    }
    const opening = isGuestOpeningSnapshot(message);
    const folded = mirror.applySnapshot(event, opening);
    if (!folded?.state) return false;
    if (mirrorOnly) return true;
    if (!campaign) return false;
    projectStateOntoCampaignStore(store, campaignId, folded.state);
    // When a verified opening replaces history, refresh fields held only in
    // the saved record before confirming the new view.
    const rewritten =
      opening &&
      mirror.campaign?.campaignId === campaignId &&
      replacesCampaignHistory(
        { state: mirror.campaign, lastSequence: mirror.lastSequence },
        folded,
      );
    if (
      tagged &&
      (needsRecord ||
        rewritten ||
        event.sequence >= 0 ||
        guestForcesDiffer(campaign.forces, folded.state))
    ) {
      recordsReadByView.add(folded.state);
      return readGuestCampaignAgain(campaignId);
    }
    return true;
  }
  const folded = mirror.applyEvent(event);
  if (folded) {
    if (mirrorOnly) return true;
    projectStateOntoCampaignStore(store, campaignId, folded.state);
    if (
      tagged &&
      folded.state &&
      (needsRecord || event.type === 'BattleResultRecorded')
    )
      recordsReadByView.add(folded.state);
    return (
      applyBattleResult(event) ??
      (needsRecord ? readGuestCampaignAgain(campaignId) : true)
    );
  }
  // A baseline can cover a replayed launch. A battle read can also fail
  // after the event folded. Never apply its experience patches twice.
  if (
    mirror.campaign?.campaignId !== campaignId ||
    event.sequence > mirror.lastSequence
  )
    return false;
  if (mirrorOnly) return true;
  return needsRecord || event.type === 'BattleResultRecorded'
    ? readGuestCampaignAgain(campaignId)
    : true;
}
