import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { GuestDelivery } from '@/lib/campaign/coop/campaignGuestViewReceiver';
import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { GmDecision, IGuestProposal } from '@/types/campaign/CoopCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD } from '@/lib/campaign/coop/campaignAuthoritativeFold';
import { subscribeCampaignGmAway } from '@/lib/campaign/coop/campaignGmAway';
import {
  campaignEventFromMessage,
  connectStoredCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  decideGuestProposal,
  getCoopMatchId,
  getCoopRuntimeSessionByMatch,
  openCoopRuntimeSession,
  submitGuestProposalToHost,
  subscribeCoopPendingProposals,
} from '@/lib/campaign/coop/coopRuntimeSession';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { projectStateOntoCampaignStore } from '@/stores/campaign/coopCampaignProjection';
import {
  applyGuestCampaignMessage,
  bindGuestCampaignViews,
} from '@/stores/campaign/guestCampaignView';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import {
  CampaignCoopRouteSurface,
  type CampaignCoopRouteId,
} from './CampaignCoopRouteSurface';
import {
  guestMirrorSummaryOf,
  refusalFromFrame,
  removePendingProposal,
  submitGuestProposalOverTransport,
  upsertPendingProposal,
} from './campaignCoopSurfaceHelpers';
import { useCoopAccessEnded } from './CoopAccessEndedNotice';
import { bindHostCampaignMirror } from './hostCampaignMirror';
import { pendingProposalFromWire } from './pendingProposalFromWire';
import { SharedBattleRulesPanelConnected } from './SharedBattleRulesPanelConnected';
import { useCampaignQuietWatch } from './useCampaignQuietWatch';
import { promptsBattlesRead } from './useCoopBattles';
import { coopMemberName, useCoopParticipants } from './useCoopParticipants';
import { promptsRulesRead } from './useSharedBattleRules';

export interface CampaignCoopRouteSurfaceConnectedProps {
  readonly campaign: ICampaign | null;
  readonly routeId: CampaignCoopRouteId;
  readonly dashboardMount?: boolean;
  /** Called at each frame that can change the session's list of battles. */
  readonly onBattleNews?: () => void;
  /** Shown below what waits for an answer, and above the long battle rules. */
  readonly children?: React.ReactNode;
}

/**
 * Binds the co-op campaign route surface to the live campaign sync stream.
 * A host opens its runtime session, folds each campaign frame its transport
 * delivers through `hostCampaignMirror`. A guest feeds the
 * frames into the mirror store and projects the mirror onto the campaign
 * store. Both roles track pending proposals and the server's last refusal.
 * A guest's proposals go over its transport and a host's decisions over
 * its own; without that transport both go through the runtime session.
 */
export function CampaignCoopRouteSurfaceConnected({
  campaign,
  routeId,
  dashboardMount,
  onBattleNews,
  children,
}: CampaignCoopRouteSurfaceConnectedProps): React.ReactElement | null {
  const store = useCampaignStore();
  const campaignId = campaign?.id;
  const hostsSession = useHostsCoopSession(campaign?.coopSession);
  // A browser that only holds a host-mode record opens no host connection.
  const sessionMode = campaign?.coopSession?.mode;
  const coopMode =
    sessionMode === 'host' && !hostsSession ? undefined : sessionMode;
  const roomCode = campaign?.coopSession?.roomCode;
  const matchId = getCoopMatchId(campaign?.coopSession);
  const mirrorCampaign = useCampaignMirrorStore((state) => state.campaign);
  const accessEnded = useCoopAccessEnded(matchId);
  // Host-side audit stream (task 3.6). Guests never populate this.
  const [auditEvents, setAuditEvents] = useState<readonly ICampaignEvent[]>([]);
  const [pending, setPending] = useState<readonly IPendingProposal[]>([]);
  // The last refusal the campaign server sent this host, verbatim. Held
  // as the raw wire code rather than a posture so the mapping stays in
  // one place and this component cannot invent a posture the server
  // never sent.
  const [lastRefusalCode, setLastRefusalCode] = useState<string | null>(null);
  // The server names the recovery it wants next to its refusal code; the
  // surface renders that wording verbatim, so it travels with the code.
  const [lastRefusalAction, setLastRefusalAction] = useState<string | null>(
    null,
  );
  const [runtimeReady, setRuntimeReady] = useState(false);
  // True while the campaign transport is retrying a dropped connection.
  const [reconnecting, setReconnecting] = useState(false);
  // Guest: true while the server says the game master is not connected.
  const [gmAway, setGmAway] = useState(false);
  // True once the campaign transport has given up for good.
  const [closed, setClosed] = useState(false);
  // Guest: what the connection says it has installed; undefined without one.
  const [delivery, setDelivery] = useState<GuestDelivery | undefined>(() =>
    readCoopCampaignToken(matchId) === null
      ? undefined
      : (getActiveCampaignSyncTransport(matchId)?.guestDelivery?.() ??
        'waiting'),
  );
  const [savedFrames, setSavedFrames] = useState(0);
  // Host: counts the connections closed to be sent a baseline again.
  const [baselinesAsked, setBaselinesAsked] = useState(0);
  const passOnNews = useCallback(
    (message: IServerMessage): void => {
      if (promptsRulesRead(message, matchId)) setSavedFrames((n) => n + 1);
      if (promptsBattlesRead(message)) onBattleNews?.();
    },
    [matchId, onBattleNews],
  );
  const latestCampaignRef = useRef<ICampaign | null>(campaign);
  latestCampaignRef.current = campaign;
  // Rejoins a transport that stays quiet after binding.
  const {
    rejoins,
    recoveryError,
    bind: watchTransport,
  } = useCampaignQuietWatch(campaignId, matchId);
  const applyRefusal = useCallback((message: IServerMessage): void => {
    const refusal = refusalFromFrame(message);
    if (refusal === undefined) return;
    setLastRefusalCode(refusal?.code ?? null);
    setLastRefusalAction(refusal?.action ?? null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (coopMode !== 'host') {
      setRuntimeReady(true);
      return () => {
        cancelled = true;
      };
    }

    const currentCampaign = latestCampaignRef.current;
    if (!currentCampaign) {
      setRuntimeReady(true);
      return () => {
        cancelled = true;
      };
    }

    setRuntimeReady(false);
    void openCoopRuntimeSession(currentCampaign, {
      // The host's live campaign, so a refreshed market is the one judged.
      readCampaign: () => latestCampaignRef.current,
    }).then(() => {
      if (!cancelled) {
        setRuntimeReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, coopMode, roomCode]);

  useEffect(() => {
    if (!matchId || !runtimeReady) {
      setPending([]);
      return () => undefined;
    }
    return subscribeCoopPendingProposals(matchId, setPending);
  }, [matchId, runtimeReady]);

  useEffect(() => {
    if (coopMode !== 'host' || !matchId || !roomCode || !campaignId) {
      return () => undefined;
    }
    const live = getActiveCampaignSyncTransport(matchId);
    const transport = connectStoredCampaignSyncTransport({
      expectedCampaignId: campaignId,
      matchId,
      role: 'host',
      roomCode,
      // A host quotes EMPTY's cursor. No arm a host connection reaches reads
      // it; it is right for a resumable replica path.
      lastSeq: EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD.lastSequence,
    });
    if (!transport) return () => undefined;
    const offReconnect = transport.onReconnecting?.((retrying) => {
      setReconnecting(retrying);
      // Each join is sent the whole queue. What was decided while nobody
      // could say so here is not in it.
      if (!retrying) setPending([]);
    });
    const offClose = transport.onClose?.(() => setClosed(true));

    // The GM's mirror of the stream belongs to the connection. A remount on
    // the same live one shows what arrived meanwhile. Any other binding starts
    // empty and adopts the baseline its connection is hydrated with. A server
    // that awaits no receipts sends that only once, so on a connection that had
    // it before, the first event has the page connect again for another.
    const mirror = bindHostCampaignMirror({
      campaignId,
      matchId,
      transport,
      reused: transport === live,
      onNeedsBaseline: () => {
        transport.close();
        setBaselinesAsked((count) => count + 1);
      },
    });
    const watch = watchTransport({
      transport,
      campaignId,
      behind: mirror.behind,
    });
    const offFrame = transport.onFrame((message) => {
      watch.consume(message);
      // Holding the last refusal lets the GM surface gate the control the
      // server would refuse instead of letting the host press it.
      applyRefusal(message);
      passOnNews(message);
      // Task 3.6: keep the GM's received stream so the scope audit panel
      // can show how each event was classified at emission. Host-only -
      // this accumulation never runs on a guest surface.
      const auditable = campaignEventFromMessage(message);
      if (auditable) setAuditEvents((current) => [...current, auditable]);
      if (message.kind === 'CampaignProposal') {
        const currentCampaign = latestCampaignRef.current;
        if (!currentCampaign) return;
        const pendingEntry = pendingProposalFromWire(
          message.proposal,
          currentCampaign,
        );
        if (!pendingEntry) return;
        setPending((current) => upsertPendingProposal(current, pendingEntry));
        return;
      }
      if (message.kind === 'CampaignDecision') {
        setPending((current) =>
          removePendingProposal(current, message.proposalId),
        );
      }
    });
    return () => {
      offFrame();
      offReconnect?.();
      offClose?.();
      setClosed(false);
      setReconnecting(false);
      watch.dispose();
      mirror.release();
    };
  }, [
    applyRefusal,
    baselinesAsked,
    campaignId,
    coopMode,
    passOnNews,
    matchId,
    rejoins,
    roomCode,
    store,
    watchTransport,
  ]);

  useEffect(() => {
    if (coopMode !== 'guest' || !matchId || !roomCode || !campaignId) {
      return () => undefined;
    }
    const token = readCoopCampaignToken(matchId);
    if (!token) return () => undefined;

    // A mirror belonging to another guest or campaign proves no cursor for this seat.
    const mirror = useCampaignMirrorStore.getState();
    const sameSeat =
      mirror.campaign?.campaignId === campaignId &&
      mirror.localPeerId === token.playerId;
    const transport = connectStoredCampaignSyncTransport({
      expectedCampaignId: campaignId,
      matchId,
      role: 'guest',
      roomCode,
      // A fresh connection cannot trust a fold whose saved read may have failed.
      // An already open transport resumes from its own applied position.
      lastSeq: -1,
    });
    if (!transport) return () => undefined;
    const offReconnect = transport.onReconnecting?.(setReconnecting);
    const offClose = transport.onClose?.(() => setClosed(true));
    const offGmAway = subscribeCampaignGmAway(transport, setGmAway);

    const watch = watchTransport({ transport, campaignId });
    if (sameSeat)
      projectStateOntoCampaignStore(store, campaignId, mirror.campaign);
    bindGuestCampaignViews(transport);
    // A connection that cannot tell is not one that still waits.
    if (!transport.onGuestDelivery) setDelivery('unconfirmed');
    const offDelivery = transport.onGuestDelivery?.(setDelivery);
    const offFrame = transport.onFrame((message) => {
      watch.consume(message);
      // The guest gets the SAME refusal channel and rules as the host: a
      // guest's replica reads "up to date" because it IS, and "up to date"
      // is precisely what reads as permission.
      applyRefusal(message);
      passOnNews(message);
      // Tagged views already have a single consumer, shared with the forces page.
      if ('viewId' in message && message.viewId) return;
      void applyGuestCampaignMessage(campaignId, token.playerId, message);
    });
    return () => {
      offFrame();
      offReconnect?.();
      offClose?.();
      offGmAway();
      offDelivery?.();
      setDelivery('waiting');
      setClosed(false);
      setGmAway(false);
      setReconnecting(false);
      watch.dispose();
    };
  }, [
    applyRefusal,
    campaignId,
    coopMode,
    passOnNews,
    matchId,
    rejoins,
    roomCode,
    store,
    watchTransport,
  ]);

  const proposalTransport = useCallback(
    (proposal: IGuestProposal) => {
      const transport = getActiveCampaignSyncTransport(matchId);
      if (coopMode === 'guest' && transport) {
        return submitGuestProposalOverTransport(transport, proposal);
      }
      return submitGuestProposalToHost(matchId, proposal);
    },
    [coopMode, matchId],
  );

  const onDecide = useCallback(
    (proposalId: string, decision: GmDecision): void => {
      const transport = getActiveCampaignSyncTransport(matchId);
      if (coopMode === 'host' && transport) {
        transport.sendDecision(proposalId, decision);
        return;
      }
      void decideGuestProposal(matchId, proposalId, decision);
    },
    [coopMode, matchId],
  );

  // Read only while the host has a proposal to put a name to.
  const { list: participants } = useCoopParticipants(
    coopMode === 'host' && pending.length > 0 ? matchId : undefined,
  );
  const playerNames = useMemo(
    () =>
      new Map(
        participants?.participants.map((member) => [
          member.participantId,
          coopMemberName(member),
        ]),
      ),
    [participants],
  );

  const proposingPlayerId = useMemo(() => {
    const storedToken = readCoopCampaignToken(matchId);
    if (campaign?.coopSession?.mode === 'guest' && storedToken) {
      return storedToken.playerId;
    }
    return campaign?.coopSession ? campaign.coopSession.mode : 'co-op-guest';
  }, [campaign?.coopSession, matchId]);

  // Read on every render, like the controls that offer the sign-in. A
  // connection outlives a sign-in that was dropped, and still brings news. A
  // guest in the window that runs the session needs neither.
  const connectionGap = !matchId
    ? undefined
    : readCoopCampaignToken(matchId) === null &&
        getActiveCampaignSyncTransport(matchId) === null &&
        !(coopMode === 'guest' && getCoopRuntimeSessionByMatch(matchId))
      ? 'signed-out'
      : closed
        ? 'closed'
        : reconnecting
          ? 'reconnecting'
          : undefined;

  const guestMirrorSummary = useMemo(() => {
    if (campaign?.coopSession?.mode !== 'guest') return undefined;
    return guestMirrorSummaryOf({
      accessEnded,
      // The tab's one mirror may be that of a campaign it is not showing.
      mirrorCampaign:
        mirrorCampaign?.campaignId === campaignId ? mirrorCampaign : null,
      connectionGap,
      delivery,
      gmAway,
      hasToken: readCoopCampaignToken(matchId) !== null,
    });
  }, [
    accessEnded,
    campaign?.coopSession?.mode,
    campaignId,
    connectionGap,
    delivery,
    gmAway,
    matchId,
    mirrorCampaign,
  ]);

  const surface = (
    <CampaignCoopRouteSurface
      campaign={campaign}
      routeId={routeId}
      dashboardMount={dashboardMount}
      pendingProposals={pending}
      auditEvents={auditEvents}
      onDecide={onDecide}
      proposalTransport={proposalTransport}
      proposingPlayerId={proposingPlayerId}
      playerNames={playerNames}
      connectionGap={connectionGap}
      lastRefusalCode={lastRefusalCode}
      lastRefusalAction={lastRefusalAction}
      onClearRefusal={() => {
        setLastRefusalCode(null);
        setLastRefusalAction(null);
      }}
      guestMirrorSummary={guestMirrorSummary}
    />
  );
  // CF-H7: one persistent live region for recovery or a reason the server
  // could not open the campaign. The surface never remounts around it. A
  // guest's own banner says when the connection is being restored.
  return (
    <>
      <p role="status" aria-live="polite">
        {reconnecting && coopMode !== 'guest'
          ? 'Reconnecting to the campaign...'
          : recoveryError}
      </p>
      {surface}
      {children}
      {dashboardMount && campaignId && matchId && !accessEnded ? (
        <SharedBattleRulesPanelConnected
          campaignId={campaignId}
          sessionId={matchId}
          refreshKey={savedFrames}
        />
      ) : null}
    </>
  );
}
