import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { GmDecision, IGuestProposal } from '@/types/campaign/CoopCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD,
  foldCampaignFrame,
} from '@/lib/campaign/coop/campaignAuthoritativeFold';
import { subscribeCampaignGmAway } from '@/lib/campaign/coop/campaignGmAway';
import { claimCampaignHostFold } from '@/lib/campaign/coop/campaignHostFoldStore';
import {
  campaignEventFromMessage,
  connectStoredCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  decideGuestProposal,
  getCoopMatchId,
  openCoopRuntimeSession,
  submitGuestProposalToHost,
  subscribeCoopPendingProposals,
} from '@/lib/campaign/coop/coopRuntimeSession';
import {
  hasCoopAccessEnded,
  subscribeCoopSessionEnded,
} from '@/lib/campaign/coop/coopSessionEnded';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import {
  projectStateOntoCampaignStore,
  readGuestCampaignAgain,
} from '@/stores/campaign/coopCampaignProjection';
import { applyBattleResult } from '@/stores/campaign/guestBattleResult';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import {
  CampaignCoopRouteSurface,
  type CampaignCoopRouteId,
} from './CampaignCoopRouteSurface';
import {
  foldedRevisionOf,
  guestMirrorSummaryOf,
  refreshSavedRecordAfterCommit,
  refusalFromFrame,
  removePendingProposal,
  savedRowBehindBaseline,
  submitGuestProposalOverTransport,
  tellsHostNothingNew,
  upsertPendingProposal,
} from './campaignCoopSurfaceHelpers';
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
}

/**
 * Binds the co-op campaign route surface to the live campaign sync stream.
 * A host opens its runtime session, folds each campaign frame its transport
 * delivers into its module-scoped fold, projects every fold that accepted a
 * frame onto the campaign store (the projection a guest uses), and after folding a committed event
 * has the persistence store re-read the saved record. A guest feeds the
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
  const mirrorLastSequence = useCampaignMirrorStore(
    (state) => state.lastSequence,
  );
  const accessEnded = useSyncExternalStore(
    subscribeCoopSessionEnded,
    () => hasCoopAccessEnded(matchId),
    () => false,
  );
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
  const [savedFrames, setSavedFrames] = useState(0);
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
  } = useCampaignQuietWatch();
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
    const transport = connectStoredCampaignSyncTransport({
      expectedCampaignId: campaignId,
      matchId,
      role: 'host',
      roomCode,
      // A new socket starts a fresh EMPTY lineage below and a reused one
      // ignores the cursor, so a host always quotes EMPTY's. On the wire
      // this is currently INERT for a host and is not claimed otherwise:
      // a cold connect holds -1, which the transport omits, and no arm
      // reachable from a host connection reads `lastSeq` - the host arm
      // and the membership rejoin both call `joinMember` unconditionally
      // and the grant/replica route never reads it, leaving only the
      // fallback resync arm a host does not take. It is carried so the
      // cursor is already correct when the cutover routes a GM replica
      // down the resumable path.
      lastSeq: EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD.lastSequence,
    });
    if (!transport) return () => undefined;
    const offReconnect = transport.onReconnecting?.(setReconnecting);
    const offClose = transport.onClose?.(() => setClosed(true));

    // The GM's fold of the stream it publishes lives in a module-scoped
    // store (CF11). A remount on the same live bound transport continues
    // its lineage, so the next frame folds onto the facts already held. Any
    // other binding starts a fresh cell at EMPTY, so a reconnect adopts its
    // hydration baseline at 0 (P2CF2).
    const { cell: hostFold, continued } = claimCampaignHostFold({
      campaignId,
      matchId,
      transport,
    });
    // `serverState`: a baseline or checkpoint, or the remount re-projection,
    // installs without marking dirty. A committed event's fold stays an
    // edit: a snapshot-authority row does not move on a co-op command, so
    // the host's save is what persists it, and on a journal-native campaign
    // refreshSavedRecordAfterCommit adopts the rewritten row and clears it.
    // So does a baseline whose saved row is behind it (2.3.61): after a
    // full reload, the commands the row lacks are the host's to save.
    const projectHostFoldToCampaign = (serverState: boolean): void =>
      projectStateOntoCampaignStore(
        store,
        campaignId,
        hostFold.current.state,
        serverState,
      );

    const watch = watchTransport({ transport, campaignId });
    if (continued) projectHostFoldToCampaign(true);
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
      if (auditable) {
        setAuditEvents((current) => [...current, auditable]);
        // ...and fold it into the state the REST of the GM's dashboard
        // reads. Without this the host saw its own committed events
        // only in the audit panel: the campaign object stayed at
        // whatever the page loaded with until a reload, which is the
        // host-view staleness recorded on
        // 2026-08-22. `foldCampaignFrame` returns the fold unchanged
        // (by reference) for a stale or unparseable frame, so a
        // rejected frame re-projects nothing.
        const folded = foldCampaignFrame(hostFold.current, auditable);
        if (folded !== hostFold.current) {
          const isOldNews =
            message.kind === 'CampaignEvent' &&
            tellsHostNothingNew(
              auditable,
              hostFold.current.state,
              folded.state,
              store.getState().campaign,
            );
          hostFold.current = folded;
          hostFold.revision = foldedRevisionOf(auditable);
          if (!isOldNews)
            projectHostFoldToCampaign(
              message.kind !== 'CampaignEvent' &&
                !savedRowBehindBaseline(auditable),
            );
          // A committed event, never the CampaignSnapshot-kind baseline a
          // (re)connect hydrates with: on a journal-native campaign the
          // command behind it rewrote the saved record at the next row
          // version (U35e), which the host's next whole-envelope save
          // must carry or be refused 409 and rolled back.
          if (message.kind === 'CampaignEvent') {
            refreshSavedRecordAfterCommit(auditable);
          }
        }
      }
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

  useEffect(() => {
    if (coopMode !== 'guest' || !matchId || !roomCode || !campaignId) {
      return () => undefined;
    }
    const token = readCoopCampaignToken(matchId);
    if (!token) return () => undefined;

    const transport = connectStoredCampaignSyncTransport({
      expectedCampaignId: campaignId,
      matchId,
      role: 'guest',
      roomCode,
      lastSeq: useCampaignMirrorStore.getState().lastSequence,
    });
    if (!transport) return () => undefined;
    const offReconnect = transport.onReconnecting?.(setReconnecting);
    const offGmAway = subscribeCampaignGmAway(transport, setGmAway);

    const projectMirrorToCampaign = (): void =>
      projectStateOntoCampaignStore(
        store,
        campaignId,
        useCampaignMirrorStore.getState().campaign,
      );

    const watch = watchTransport({ transport, campaignId });
    projectMirrorToCampaign();
    const offFrame = transport.onFrame((message) => {
      watch.consume(message);
      // The guest gets the SAME refusal channel and rules as the host: a
      // guest's replica reads "up to date" because it IS, and "up to date"
      // is precisely what reads as permission.
      applyRefusal(message);
      passOnNews(message);
      // What changed is in the saved campaign only.
      if (message.kind === 'CampaignForcesChanged') {
        void readGuestCampaignAgain(campaignId);
        return;
      }
      const event = campaignEventFromMessage(message);
      if (!event) return;
      const mirrorStore = useCampaignMirrorStore.getState();
      if (event.type === 'CampaignSnapshotPublished') {
        if (!mirrorStore.peers) {
          mirrorStore.beginMirror(
            {
              hostPeerId: event.authorPlayerId,
              guestPeerId: token.playerId,
            },
            token.playerId,
          );
        }
        mirrorStore.applySnapshot(event, event.sequence < 0 ? 0 : undefined);
      } else {
        mirrorStore.applyEvent(event);
        applyBattleResult(event);
      }
      projectMirrorToCampaign();
    });
    return () => {
      offFrame();
      offReconnect?.();
      offGmAway();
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
  // connection outlives a sign-in that was dropped, and still brings news.
  const connectionGap = !matchId
    ? undefined
    : readCoopCampaignToken(matchId) === null &&
        getActiveCampaignSyncTransport(matchId) === null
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
      mirrorCampaign,
      reconnecting,
      gmAway,
      mirrorLastSequence,
      hasToken: readCoopCampaignToken(matchId) !== null,
    });
  }, [
    accessEnded,
    campaign?.coopSession?.mode,
    gmAway,
    matchId,
    mirrorCampaign,
    mirrorLastSequence,
    reconnecting,
  ]);

  const surface = (
    <CampaignCoopRouteSurface
      compactAvailability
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
  // CF-H7: one persistent live region, empty until quiet-window recovery is
  // exhausted; reload retries. The surface never remounts around it. A
  // guest's own banner says when the connection is being restored.
  return (
    <>
      <p role="status" aria-live="polite">
        {reconnecting && coopMode !== 'guest'
          ? 'Reconnecting to the campaign...'
          : recoveryError}
      </p>
      {surface}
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
