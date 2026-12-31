import Link from 'next/link';
import React, { useMemo, useRef } from 'react';

import type {
  IMatchClosedInfo,
  IMatchPausedInfo,
  IMultiplayerError,
} from '@/hooks/useMultiplayerSession';
import type { IClientLifecycleState } from '@/lib/multiplayer/client';
import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { TacticalLifecycleProjectionSignal } from '@/lib/multiplayer/tacticalLifecycleState';
import type { UnitOwners } from '@/lib/multiplayer/unitCommand';
import type { FogDetail } from '@/types/gameplay/FogView';
/**
 * NetworkedGameSurface — the playable client surface for a launched
 * networked match.
 *
 * It shows the client's mirror session, built only from the server's `Event`
 * stream, on the shared battle screen (`ServerBattle`), and forwards the
 * player's orders to the server. Every match opens on it, also one from before
 * the turns by unit (no `sequencedTurns`).
 *
 * It NEVER resolves an order: the mirror changes only when a broadcast event
 * arrives, and a refused order comes back as an `Error` envelope, shown here.
 */
import type {
  IGameEvent,
  IGameIntent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IWentBackTo } from '@/types/multiplayer/Protocol';

import { BattleViewer } from '@/components/gameplay/battleSidesContext';
import { useBattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { KeptLogContext } from '@/components/gameplay/effects/pastEvents';
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { boardResult } from '@/components/gameplay/post-battle/battleResultBanner';
import { soleOpponentName } from '@/components/gameplay/serverBattle/opponentName';
import { ServerBattle } from '@/components/gameplay/serverBattle/ServerBattle';
import { useFreeOrder } from '@/components/gameplay/serverBattle/useFreeOrder';
import { freeForAllName } from '@/components/gameplay/sideLook';
import { deriveLabelNames } from '@/components/gameplay/tabletop/labelNames';
import { turnInstruction } from '@/components/gameplay/turnSequence/turnPresentation';
import { VolleyReview } from '@/components/gameplay/turnSequence/TurnReadout';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AppIcon } from '@/components/ui/AppIcon';
import { projectActiveUnitId } from '@/hooks/gameplay/phaseQueueProjection';
import { IntentNoticeKind } from '@/hooks/multiplayerNotices';
import { useHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
import {
  buildNetworkedTacticalAuthorityProjection,
  extractPlayerSafeCommandResults,
} from '@/lib/command-screen';
import {
  concedeIntent,
  gmCorrectionIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { hostedBattleIntent } from '@/lib/multiplayer/hostedBattleIntent';
import { type NetworkedMovementCapabilities } from '@/lib/multiplayer/hostedMovementCapabilities';
import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { tacticalCommandAvailability } from '@/lib/multiplayer/tacticalCommandGate';
import {
  tacticalBoardLifecycle,
  deriveTacticalWireFacts,
} from '@/lib/multiplayer/tacticalLifecycleState';
import {
  awaitedCommanders,
  deriveTurnOwnership,
  localSideFromSeats,
} from '@/lib/multiplayer/turnOwnership';
import { SHARED_SCREEN_ID } from '@/lib/timing/timingSwitch';
import {
  GameEventType,
  GameSide,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';
import { isTokenVisibleToViewer } from '@/utils/gameplay/viewerTokenVisibility';

import type { ConfirmGmRewind } from './GmRewindPreviewDialog';
import type { GmRewindPreviewOutcome } from './gmRewindPreviewPhrasing';

import {
  BattleMessage,
  BattleRow,
} from '../gameplay/compactBattle/BattleWindow';
import { GameMasterReveal } from './GameMasterReveal';
import { knownBoard } from './knownBoard';
import { MatchResult } from './MatchResult';
import { NetworkedActionBar } from './NetworkedGameSurface.actionbar';
import {
  NETWORKED_ACTION_REFUSAL_ID,
  networkedOrderAvailability,
} from './NetworkedGameSurface.actionContext';
import {
  AwayNotices,
  MarkAwayList,
  useBackByAnyAction,
  type IAwayProps,
} from './NetworkedGameSurface.away';
import { BranchRecoveryInstruction } from './NetworkedGameSurface.branchRecovery';
import {
  ConcedeControl,
  PauseConcession,
  ConcessionNotice,
} from './NetworkedGameSurface.concede';
import { NetworkedGmCorrection } from './NetworkedGameSurface.gmCorrection';
import {
  NetworkedGmRewindControls,
  useGmRewindFlow,
  type IGmRewindFlow,
} from './NetworkedGameSurface.gmRewind';
import styles from './NetworkedGameSurface.module.css';
import {
  IntentErrorToast,
  MatchClosedPanel,
  MatchLoadingState,
  MatchPauseOverlay,
  MissionTakeOver,
  SpectatorIndicator,
} from './NetworkedGameSurface.overlays';
import {
  MatchActions,
  MatchGmTools,
  NetworkedAuthorityStrip,
  NetworkedCommandResultFeed,
} from './NetworkedGameSurface.panels';
import {
  UnitControlNotice,
  useCrewCommand,
} from './NetworkedGameSurface.unitControl';
import { networkedResultControls } from './NetworkedResultControls';
import {
  PassScreen,
  SharedTurn,
  useSharedScreen,
  type ISharedScreen,
} from './sharedScreen';
import {
  quietBattleStatus,
  TacticalLifecycleStateBanner,
} from './TacticalLifecycleStateBanner';

// =============================================================================
// Types
// =============================================================================

export interface INetworkedGameSurfaceProps {
  readonly playerAdapted?: readonly import('@/lib/battle-session/soloRoster').ISoloCombatProfile[];
  /** Live room fills its frame. Embedded co-op callers size themselves. */
  readonly fitViewport?: boolean;
  /** Hub navigation and room identity stay available before and during play. */
  readonly roomHeader?: React.ReactNode;
  /** The lobby retains this for the tab, even when the page marker expires. */
  readonly homeGuest?: boolean;
  /** Host controls beside the paused board's waiting message. */
  readonly rejoin?: React.ReactNode;
  readonly compactAvailability?: boolean;
  /** Read-only client mirror session; `null` until the seed event lands. */
  readonly mirrorSession: IGameSession | null;
  /** Ordered `IGameEvent[]` the mirror was built from (animations/effects). */
  readonly mirrorEvents: readonly IGameEvent[];
  /** Lobby seat array — the local player's side is derived from it. */
  readonly seats: readonly IMatchSeat[];
  /** The local player's id — matched against the seat occupants. */
  readonly playerId: string;
  /** High-level connection lifecycle from `useMultiplayerSession`. */
  readonly status:
    | 'idle'
    | 'connecting'
    | 'ready'
    | 'paused'
    | 'closed'
    | 'error';
  /** `MatchPaused` payload while paused; `null` otherwise (D6). */
  readonly pausedInfo: IMatchPausedInfo | null;
  /** Terminal `Close` payload once closed; `null` before (D6). */
  readonly closedInfo: IMatchClosedInfo | null;
  /** Tries to reconnect now; null unless the quick tries have failed. */
  readonly onReconnect?: (() => void) | null;
  /** Any connection failure belongs to the same row as Reconnect. */
  readonly sessionError?: IMultiplayerError | null;
  /** Most recent non-fatal server `Error` envelope (D3). */
  readonly intentError: IMultiplayerError | null;
  /** Where the game master last went back to, for the battle log. */
  readonly wentBackTo?: IWentBackTo | null;
  /** Clear the non-fatal intent error (toast dismiss). */
  readonly onClearIntentError: () => void;
  /** Forward a player action to the server (D3). */
  readonly onSendGameIntent: (intent: IGameIntent) => boolean;
  readonly hostPlayerId?: string | null;
  /** Sends a decision about a player who is away, or the way back from it. */
  readonly onAway?: IAwayProps['onAway'];
  readonly away?: IAwayProps['away'];
  readonly disconnectedSlots?: IAwayProps['disconnectedSlots'];
  /** Tell the other side about a unit; only a host without a side sees it. */
  readonly onRevealUnit?: (
    unitId: string,
    detail: FogDetail,
    toSide: GameSide,
  ) => void;
  /**
   * Asks the authority what a rewind to a chosen revision would touch
   * (umbrella 19.3). The lobby page binds `previewGmCombatRewind`, which
   * returns the route union plus `unavailable` for transport failures so
   * the page does not throw as control flow. Absent (spectate, or a page
   * that has not wired it) means the control renders disabled with the
   * reason rather than looking live.
   */
  readonly onPreviewRewind?: (
    targetRevision?: number,
  ) => Promise<GmRewindPreviewOutcome>;
  readonly rewindPoints?: readonly IGmRewindPoint[];
  /**
   * Applies the preview the GM was shown. The dialog awaits this and
   * stays open on a refusal so the reason is not dropped.
   */
  readonly onConfirmRewind?: ConfirmGmRewind;
  /** Public connection/delivery facts exposed by the multiplayer client. */
  readonly clientLifecycle?: IClientLifecycleState;
  /** Branch-gated history signal; null in the live multiplayer client today. */
  readonly projectionSignal?: TacticalLifecycleProjectionSignal | null;
  /**
   * M3 (add-matchmaking-and-spectator) — render the surface in
   * read-only spectator mode. When `true` the intent-emit action bar is
   * replaced by a passive `SpectatorIndicator`: no movement, attack,
   * phase, or concede controls are mounted, so a spectator can never
   * produce an `Intent` from the UI. Defaults to `false` (player mode).
   */
  readonly spectator?: boolean;
  /**
   * The local side the server assigned in its match metadata, for a
   * hosted co-op mission that has no lobby seats. Only a caller that read
   * it through the authenticated match route passes it; absent, the side
   * comes from `seats` as before. The server still refuses any command it
   * does not authorize.
   */
  readonly verifiedLocalSide?: GameSide;
  /**
   * Who deployed each unit of a hosted co-op mission, from the same server
   * metadata. Absent, the seats say whose each unit is.
   */
  readonly unitOwners?: UnitOwners;
  /**
   * Movement capability per unit id, for the hosted v4 planner (walk/run
   * and evasion contours, pre-submit forecast). The hosted wire does not
   * carry it, so a caller must supply it; absent, the planner says so and
   * draws nothing rather than inventing MP.
   */
  readonly movementCapabilities?: NetworkedMovementCapabilities;
}

// =============================================================================
// Component
// =============================================================================

/**
 * The networked game surface. Composition:
 *   - `MatchLoadingState` until the mirror is built (replay drained).
 *   - `MatchClosedPanel` once the server sends `Close`, unless the battle had
 *     ended: then the finished board stays, without orders.
 *   - otherwise the shared battle screen (`ServerBattle`), with the
 *     `MatchPauseOverlay` layered on top while paused.
 *
 * It outlives its board while the connection is down, so it keeps the record
 * of the events the board has drawn.
 */
export function NetworkedGameSurface(
  props: INetworkedGameSurfaceProps,
): React.ReactElement {
  const sideNames = props.unitOwners
    ? MISSION_SIDE_NAMES
    : sideNamesOf(props.seats);
  const rewind = useGmRewindFlow({
    ...props,
    events: props.mirrorEvents,
    sideNames,
  });
  const shared = useSharedScreen({
    session: props.mirrorSession,
    events: props.mirrorEvents,
    seats: props.seats,
    playerId: props.playerId,
    spectator: props.spectator ?? false,
  });
  return (
    <KeptLogContext.Provider value={useRef(null)}>
      <NetworkedBattle
        {...props}
        {...(shared && {
          mirrorSession: shared.view.session,
          mirrorEvents: shared.view.events,
        })}
        shared={shared}
        rewind={rewind}
        sideNames={sideNames}
      />
      {rewind.dialog}
    </KeptLogContext.Provider>
  );
}

/** The switch already appears in the open event log. */
function DeviceChangeNotice({
  children,
}: React.PropsWithChildren): React.ReactNode {
  if (useBattleSurface()?.historyOpen) return null;
  return <BattleMessage>{children}</BattleMessage>;
}

/** Match Details displays the live status while open. Keep it available
 * to screen readers on the board when the panel is closed. */
function BoardStatus({
  quiet,
  children,
}: React.PropsWithChildren<{ readonly quiet: boolean }>): React.ReactNode {
  const surface = useBattleSurface();
  if (quiet && surface?.panel === 'details') return null;
  return quiet ? (
    <div className="sr-only">{children}</div>
  ) : (
    <BattleMessage priority="recovery" role="presentation">
      {children}
    </BattleMessage>
  );
}

function NetworkedBattle({
  shared,
  rewind,
  sideNames,
  playerAdapted,
  mirrorSession: receivedSession,
  fitViewport = false,
  roomHeader,
  homeGuest,
  rejoin,
  compactAvailability,
  mirrorEvents,
  seats,
  playerId,
  status,
  pausedInfo,
  closedInfo,
  onReconnect,
  sessionError,
  intentError: notice,
  wentBackTo,
  onClearIntentError,
  onSendGameIntent,
  hostPlayerId,
  onAway,
  away,
  disconnectedSlots,
  onRevealUnit,
  clientLifecycle = LIVE_CLIENT_LIFECYCLE,
  projectionSignal = null,
  spectator: asSpectator = false,
  verifiedLocalSide,
  unitOwners,
  movementCapabilities,
}: INetworkedGameSurfaceProps & {
  /** Set for a player with several sides: whose board this is now. */
  readonly shared: ISharedScreen | null;
  readonly rewind: IGmRewindFlow;
  readonly sideNames: Readonly<Partial<Record<GameSide, string>>>;
}): React.ReactElement {
  // Somebody who watches and holds the whole record is the game master of a
  // match with hidden information. For them nothing on the board is hidden.
  const seesAll =
    asSpectator &&
    receivedSession?.config.fogOfWar === true &&
    !receivedSession.currentState.fogView;
  // A host who holds no side runs the battle: they may correct it, hidden
  // information or not. The server asks again at every correction.
  const runsBattle =
    asSpectator &&
    hostPlayerId === playerId &&
    (seesAll || receivedSession?.config.fogOfWar !== true);
  // A match from before v2.2 does not record in its opening that it hides
  // information, but only such a match arrives as a view.
  const isView = !!receivedSession?.currentState.fogView;
  const mirrorSession = useMemo(
    () =>
      receivedSession && (seesAll || isView)
        ? {
            ...receivedSession,
            config: { ...receivedSession.config, fogOfWar: isView },
          }
        : receivedSession,
    [seesAll, isView, receivedSession],
  );
  const alternating = mirrorSession?.currentState.sequencedTurns;
  const localSide = useMemo(
    () =>
      asSpectator
        ? null
        : (shared?.side ??
          verifiedLocalSide ??
          localSideFromSeats(seats, playerId)),
    [asSpectator, shared?.side, verifiedLocalSide, seats, playerId],
  );
  // Somebody without a side can only watch.
  const spectator = localSide === null;
  const ownership = useMemo(
    () => deriveTurnOwnership(mirrorSession, localSide),
    [mirrorSession, localSide],
  );
  const resolvedHostPlayerId = useMemo(
    () => hostPlayerId ?? firstOccupiedHumanPlayerId(seats),
    [hostPlayerId, seats],
  );
  const tacticalWireFacts = useMemo(
    () => deriveTacticalWireFacts(mirrorEvents, localSide),
    [localSide, mirrorEvents],
  );
  const { tacticalLifecycle, feedback, backgroundRecovery } = useMemo(
    () =>
      tacticalBoardLifecycle({
        client: clientLifecycle,
        projectionSignal,
        ...tacticalWireFacts,
      }),
    [clientLifecycle, projectionSignal, tacticalWireFacts],
  );
  // A connection error can precede a new lifecycle snapshot. Keep any
  // specific recovery reason and prevent sends from a stale live session.
  const commandGate = useMemo(() => {
    const gate = tacticalCommandAvailability(tacticalLifecycle);
    if (!gate.available || status === 'ready' || status === 'paused')
      return gate;
    return {
      available: false,
      reason:
        status === 'connecting'
          ? 'Connecting to the match. Orders resume when the board is ready.'
          : 'The match connection is unavailable. Reconnect to issue orders.',
    } as const;
  }, [tacticalLifecycle, status]);
  const awayProps: IAwayProps = {
    seats,
    playerId,
    hostPlayerId: resolvedHostPlayerId ?? '',
    away,
    disconnectedSlots,
    // A mission has its own rule: its host takes over from anybody at once.
    onAway: unitOwners ? undefined : onAway,
  };
  const presenceResponse = useBackByAnyAction(awayProps);
  const crew = useCrewCommand({
    session: mirrorSession,
    missionOwners: unitOwners,
    seats,
    localSide,
    playerId,
    hostPlayerId: resolvedHostPlayerId,
    gate: commandGate,
    backgroundRecovery,
    away,
    disconnectedSlots,
  });
  const freeOrder = useFreeOrder(mirrorSession, localSide, crew.commands);
  // A completed game stays on the board until the server closes it, and after.
  const completed = mirrorSession?.currentState.status === GameStatus.Completed;
  // The server hung up on a finished battle. Its board stays for a look back;
  // nothing about the lost connection or the match is left to act on.
  const ended =
    status === 'closed' && completed && !!mirrorSession.currentState.result;
  // `status === 'paused'` is kept as its own arm rather than folded into
  // the gate. It is a MATCH fact (a peer dropped, the server paused the
  // match) and it drives the pause OVERLAY as well as the controls; the
  // gate answers a different question - whether this client's view is
  // authoritative enough to command from. `blocked` appears on both
  // sides because the gate refuses it too, and the overlay-side arm is
  // what keeps the map covered.
  const interactionPaused =
    !ended && (status === 'paused' || tacticalLifecycle.state === 'blocked');
  const awaited = interactionPaused
    ? []
    : awaitedCommanders(crew.owners, mirrorSession, seats);
  const authorityProjection = useMemo(
    () =>
      buildNetworkedTacticalAuthorityProjection({
        playerId,
        hostPlayerId: resolvedHostPlayerId,
        canAct: ownership.canAct,
        waitingForOpponent: ownership.waitingForOpponent,
        paused: interactionPaused,
        spectator,
      }),
    [
      ownership.canAct,
      ownership.waitingForOpponent,
      playerId,
      resolvedHostPlayerId,
      spectator,
      interactionPaused,
    ],
  );

  // Project every event in the viewer's server-filtered stream. A gap left
  // by fog of war does not imply a new position for the hidden unit.
  // With hidden information the events are not the whole battle, so nothing is
  // folded from them: the server sends what this viewer knows.
  const known = useMemo(
    () => knownBoard(mirrorSession, localSide),
    [mirrorSession, localSide],
  );
  const recorded = useHexMapStateFromEvents(
    known ? NO_EVENTS : mirrorEvents,
    Infinity,
    mirrorSession?.currentState,
  );
  const hexMapState = known ?? recorded;
  // A transfer stays on the board through this phase, even across a pause
  // or reconnect. The delivered log keeps it after that.
  const deviceNews = useMemo(() => {
    const state = mirrorSession?.currentState;
    if (!state || state.status === GameStatus.Completed) return null;
    const changes = mirrorEvents.filter(
      (event) =>
        event.type === GameEventType.PlayerDeviceChanged &&
        event.turn === state.turn &&
        event.phase === state.phase,
    );
    return (
      changes.length > 0 && (
        <DeviceChangeNotice>
          {changes.map((event) => `${formatEvent(event).text}.`).join(' ')}
        </DeviceChangeNotice>
      )
    );
  }, [mirrorEvents, mirrorSession]);
  const commandResults = useMemo(
    () => extractPlayerSafeCommandResults(mirrorEvents),
    [mirrorEvents],
  );
  // ---------------------------------------------------------------------------
  // Terminal + loading branches
  // ---------------------------------------------------------------------------

  const unitNames = deriveLabelNames(
    hexMapState.tokens.filter(isTokenVisibleToViewer),
  );
  const review =
    alternating && mirrorSession ? (
      <VolleyReview
        state={mirrorSession.currentState}
        compact={fitViewport}
        collapsible={fitViewport}
        events={mirrorEvents}
        names={Object.fromEntries(
          Array.from(unitNames, ([id, label]) => [
            id,
            fitViewport ? label.full : label.accessible,
          ]),
        )}
      />
    ) : null;
  // The shared board is headed by its round and phase.
  const watchTitle = spectator && fitViewport && (
    <h1 className="sr-only">Watch Match</h1>
  );
  // A paused board already names the absent player and how to return.
  const failure =
    status === 'ready' || (status === 'paused' && mirrorSession)
      ? undefined
      : sessionError?.reason || sessionError?.code;
  const beforeBoard = failure && (
    <BattleMessage priority="recovery">
      <span>{failure}</span>
    </BattleMessage>
  );
  if (status === 'closed' && closedInfo && !ended) {
    return (
      <>
        {watchTitle}
        {roomHeader}
        {beforeBoard}
        <MatchClosedPanel info={closedInfo} showHubLink={!roomHeader} />
        {review}
      </>
    );
  }

  // Until the opening events have rebuilt the mirror there is no battle.
  if (
    !mirrorSession ||
    (!completed && mirrorSession.currentState.status !== GameStatus.Active)
  ) {
    return (
      <>
        {watchTitle}
        {roomHeader}
        {beforeBoard}
        <MatchLoadingState
          loadFailed={clientLifecycle.loadFailed}
          onReconnect={onReconnect}
        />
      </>
    );
  }

  const state = mirrorSession.currentState;
  const paused = interactionPaused;
  // A mission host can concede for the players even when only leading.
  const noticeSide = unitOwners
    ? crew.leadsMission
      ? GameSide.Player
      : null
    : localSide;
  const intentError =
    notice?.side === undefined ||
    (notice.side === noticeSide && !shared?.onTakeOver)
      ? notice
      : null;
  const pauseNotice = paused ? pausedInfo : null;
  const covered = Boolean(pauseNotice || rewind.dialog);
  // During a pause the overlay says who hosts, not the notice over the board.
  const hostNews =
    pauseNotice && intentError?.kind === IntentNoticeKind.HostChanged
      ? intentError.reason
      : undefined;
  const proposalNumber =
    crew.concession.kind === 'open'
      ? crew.concession.proposalNumber
      : undefined;
  const concede = () => {
    if (localSide !== null)
      onSendGameIntent(
        concedeIntent(mirrorSession.sideOwners?.[localSide] ?? localSide, {
          side: localSide,
          ...(crew.concession.kind === 'propose' && { proposalOnly: true }),
          ...(proposalNumber !== undefined && { proposalNumber }),
        }),
      );
  };
  const concession = localSide !== null &&
    !shared?.onTakeOver &&
    !completed &&
    proposalNumber !== undefined && (
      <ConcessionNotice
        concession={crew.concession}
        enabled={!crew.offline}
        authorityKey={`${mirrorSession.id}:${localSide}:${proposalNumber}`}
        onConcede={concede}
        onDecline={() =>
          onAway?.({ kind: 'DeclineConcede', side: localSide, proposalNumber })
        }
      />
    );
  const handoff = shared?.onTakeOver && (
    <PassScreen
      side={shared.side}
      onTakeOver={shared.onTakeOver}
      duringPause={!!pauseNotice}
    />
  );
  const pauseOverlay = pauseNotice && (
    <MatchPauseOverlay
      key={handoff ? 'handoff' : 'pause'}
      info={pauseNotice}
      rejoin={rejoin}
      concessionVote={!!concession && !unitOwners}
      matchOptions={
        !handoff &&
        !unitOwners &&
        localSide !== null && (
          <>
            {concession}
            {crew.concession.kind !== 'open' && (
              <PauseConcession>
                <ConcedeControl
                  enabled={!crew.offline}
                  authorityKey={`${mirrorSession.id}:${localSide}`}
                  sideName={shared ? freeForAllName(shared.side) : undefined}
                  step={
                    crew.concession.kind === 'propose' ? 'propose' : undefined
                  }
                  onConcede={concede}
                />
              </PauseConcession>
            )}
          </>
        )
      }
      footer={roomHeader}
      seats={handoff ? seats : undefined}
      players={handoff || unitOwners ? undefined : awayProps}
    >
      {deviceNews}
      {hostNews && <BattleMessage>{hostNews}</BattleMessage>}
      {handoff ??
        (unitOwners && onAway && hostPlayerId === playerId && (
          <MissionTakeOver
            pendingSlots={pauseNotice.pendingSlots}
            hostPlayerId={playerId}
            onTakeOver={(slotId) => onAway({ kind: 'TakeOver', slotId })}
            owners={unitOwners}
            units={state.units}
            unitName={(unitId) => unitNames.get(unitId)?.full ?? 'a unit'}
          />
        ))}
    </MatchPauseOverlay>
  );

  // ---------------------------------------------------------------------------
  // Playable surface
  // ---------------------------------------------------------------------------

  // A campaign mission has no result card and keeps the plain side names.
  const wonBy = unitOwners ? undefined : sideNames;
  const result = completed
    ? boardResult(mirrorSession, shared ? null : localSide, wonBy)
    : undefined;
  // Viewers without orders need the way out before the match readouts.
  const watchingOnly = spectator && !runsBattle && !crew.leadsMission;
  const roomNavigation = !paused && roomHeader;
  const guidance =
    alternating &&
    state.status === GameStatus.Active &&
    crew.gate === commandGate
      ? turnInstruction(state, localSide)
      : undefined;
  // A pause owns the screen. Keep an unanswered order in the queue until
  // the map returns. Only a live side's current proposal can retire a vote.
  const unanswered =
    intentError?.kind === IntentNoticeKind.LastOrderUnconfirmed;
  const errorToast = intentError &&
    !hostNews &&
    !(pauseNotice && unanswered) && (
      <IntentErrorToast
        pastVote={
          unanswered &&
          status === 'ready' &&
          !!crew.owners.size &&
          !unitOwners &&
          intentError.declinedProposal !== undefined &&
          intentError.declinedProposal !== proposalNumber
        }
        kind={intentError.kind}
        code={intentError.code}
        reason={intentError.reason}
        order={intentError.order}
        completed={completed}
        gmTools={runsBattle && !completed}
        onDismiss={onClearIntentError}
      />
    );
  const openVote = crew.owners.size > 0 && !paused && concession;
  // A fog watcher learns who stands in even when no units are visible.
  const showCrew =
    !ended && (crew.owners.size > 0 || (spectator && !!state.fogView));
  const crewNotice = showCrew && (
    <>
      {!paused && <AwayNotices {...awayProps} awaited={awaited} />}
      <UnitControlNotice
        session={mirrorSession}
        owners={crew.owners}
        seats={seats}
        playerId={spectator ? '' : playerId}
        hostPlayerId={resolvedHostPlayerId}
        unitName={(unitId) => unitNames.get(unitId)?.full ?? 'a unit'}
        away={away}
      />
    </>
  );
  const results = networkedResultControls({
    session: mirrorSession,
    playerId,
    side: spectator ? null : localSide,
    heldSides: shared?.heldSides,
    seats,
    mission: !!unitOwners,
    enabled: !paused && !crew.offline,
    onSend: onSendGameIntent,
  });
  // The host of a mission who only watches decides for the company, not for
  // a unit: they may concede the battle or rule on a result.
  const missionHostControls = spectator && crew.leadsMission && !completed && (
    <>
      <ConcedeControl
        enabled={!paused && !crew.offline}
        authorityKey={mirrorSession.id + ':host'}
        onConcede={() =>
          onSendGameIntent(concedeIntent(playerId, { side: GameSide.Player }))
        }
      />
      {results.ruling}
    </>
  );
  const playsAsHost =
    authorityProjection.viewerRole === 'host-gm' && !spectator;
  // A host who only watches may go back in every battle. With hidden
  // information a host who plays would read the other side's orders in the
  // list of points, so they may not. The server refuses them too.
  const canRewind =
    !ended &&
    ((runsBattle && !completed && rewind.ask !== undefined) ||
      (playsAsHost && receivedSession?.config.fogOfWar !== true));
  const correctionLabel = canRewind ? 'Correct or Rewind' : 'Correct a Value';
  const presenceCheck = !completed && !paused && (
    <MarkAwayList {...awayProps} awaited={awaited} />
  );
  const authority = !runsBattle && (
    <NetworkedAuthorityStrip
      projection={authorityProjection}
      completed={completed}
    />
  );
  // Keep the same projected permissions in the shared and standalone panels.
  const canCorrect = !ended && (playsAsHost || (runsBattle && !completed));
  const gmTools = (
    <>
      <div className={styles.otherTopics}>
        {canRewind && (
          <NetworkedGmRewindControls rewind={rewind} paused={paused} />
        )}
        {(playsAsHost || (runsBattle && !crew.leadsMission)) &&
          !paused &&
          results.ruling}
      </div>
      {canCorrect && (
        <NetworkedGmCorrection
          session={mirrorSession}
          unitNames={unitNames}
          paused={paused || status !== 'ready'}
          hidden={seesAll}
          canRewind={canRewind && rewind.ask !== undefined}
          onCorrect={(corrections) =>
            onSendGameIntent(gmCorrectionIntent(playerId, corrections))
          }
        />
      )}
    </>
  );
  const gate = networkedOrderAvailability(crew.gate, paused);
  const gateFeedback = crew.gate === commandGate ? tacticalLifecycle : feedback;
  const revealPanel = seesAll &&
    onRevealUnit &&
    receivedSession &&
    !completed && (
      <GameMasterReveal
        session={receivedSession}
        sideNames={sideNames}
        disabled={!gate.available}
        onReveal={onRevealUnit}
      />
    );
  const boardSide = localSide ?? GameSide.Player;
  const peer = mirrorSession.sideOwners?.[boardSide] ?? boardSide;
  const quiet = !failure && quietBattleStatus(feedback);
  const showStatus = !ended && (!completed || !quiet);
  const lifecycle = (
    <TacticalLifecycleStateBanner
      posture={feedback}
      connected={status === 'ready'}
      finalizedPhase={tacticalWireFacts.finalizedPhase}
      failure={failure}
      onReconnect={onReconnect}
    />
  );
  return (
    <section
      id={shared ? SHARED_SCREEN_ID : undefined}
      data-testid="networked-game-surface"
      data-fit-viewport={fitViewport || undefined}
      data-match-closed={ended || undefined}
      className={fitViewport ? styles.room : 'relative h-[80dvh] min-h-80'}
    >
      <div
        data-testid="networked-map-viewport"
        data-presence-response={
          (showCrew && !paused && presenceResponse) || undefined
        }
        data-battle-covered={covered || undefined}
        inert={covered || Boolean(shared?.onTakeOver)}
        // Nothing of the board may lie above the cover.
        className={`grid h-full grid-cols-1 grid-rows-[minmax(0,1fr)] ${pauseNotice || handoff ? 'isolate' : ''} ${handoff ? 'invisible' : ''}`}
      >
        <ServerBattle
          session={mirrorSession}
          activeUnitId={
            freeOrder ? freeOrder.unitId : projectActiveUnitId(mirrorSession)
          }
          freeOrder={freeOrder}
          playerSide={boardSide}
          watching={
            spectator && <SpectatorIndicator compact gameMaster={runsBattle} />
          }
          detailsAction={
            !completed &&
            runsBattle && (
              <>
                <span>
                  {revealPanel ? 'Reveal or Correct' : correctionLabel}
                </span>
                <small>GM Tools</small>
              </>
            )
          }
          gate={gate}
          commandedBy={crew.commandedBy}
          sideNames={wonBy}
          result={result}
          opponentName={soleOpponentName({
            seats,
            session: mirrorSession,
            viewerSide: spectator ? null : localSide,
            awayPlayerIds: away?.marked,
          })}
          playerAdapted={playerAdapted}
          movementCapabilities={movementCapabilities}
          onOrder={(order) => {
            if (spectator || !gate.available || status !== 'ready') return;
            onSendGameIntent(hostedBattleIntent(peer, order));
          }}
          mode="hosted"
          viewerId={playerId}
          paused={paused}
          answering={showCrew && !paused && presenceResponse}
          wentBackTo={wentBackTo}
          details={
            <aside
              data-testid="networked-surface-side"
              className={styles.matchDetails}
            >
              <div className={styles.otherTopics}>
                {watchingOnly && roomNavigation}
                <MatchActions guidance={guidance}>
                  {!completed && !spectator && (
                    <NetworkedActionBar
                      pickedUnitId={freeOrder?.unitId}
                      session={mirrorSession}
                      ownership={ownership}
                      paused={paused}
                      commandGate={crew.gate}
                      crew={crew}
                      resultClaim={results.claim}
                      sideName={
                        shared ? freeForAllName(shared.side) : undefined
                      }
                      onSendIntent={onSendGameIntent}
                    />
                  )}
                  {missionHostControls}
                </MatchActions>
                {revealPanel}
                {!roomHeader && (
                  <ModeAvailabilityNotice
                    mode="hosted"
                    compact={compactAvailability}
                  />
                )}
              </div>
              {(canRewind || canCorrect) && (
                <MatchGmTools>{gmTools}</MatchGmTools>
              )}
              <div className={styles.otherTopics}>
                <NetworkedCommandResultFeed results={commandResults} />

                {unitOwners && authority}
                {!watchingOnly && roomNavigation}
                {!unitOwners && authority}
                {presenceCheck}
                {/* Without a room header the closed match needs its own exit. */}
                {ended && !roomHeader && (
                  <Link
                    href="/multiplayer"
                    data-testid="match-closed-hub-link"
                    className="flex size-11 items-center justify-center"
                    aria-label="Back to Multiplayer"
                    title="Back to Multiplayer"
                  >
                    <AppIcon name="sign-out" size="control" />
                  </Link>
                )}
                {quiet && showStatus && (
                  <div className={styles.quietStatus}>
                    <BattleRow>{lifecycle}</BattleRow>
                  </div>
                )}
              </div>
            </aside>
          }
          notice={
            <>
              {/* A campaign mission shows its own result. */}
              {result && (!unitOwners || ended) && (
                <MatchResult
                  homeGuest={homeGuest}
                  sessionId={mirrorSession.id}
                  side={shared ? null : localSide}
                  result={result}
                />
              )}
              {shared?.turnOf && !completed && (
                <SharedTurn side={shared.turnOf} />
              )}
              {showStatus && (
                <BoardStatus quiet={quiet}>{lifecycle}</BoardStatus>
              )}
              {/* No panel opens while the stream is blocked. */}
              <BranchRecoveryInstruction
                recoveryAction={tacticalLifecycle.recoveryAction}
              />
              {crewNotice}
              {openVote}
              {results.notice}
              {/* The board and Match Details share a single description.
                    The live banner announces stream interruptions and the
                    waiting control already names the active teammate. */}
              {!ended && !gate.available && !spectator && (
                <p
                  id={NETWORKED_ACTION_REFUSAL_ID}
                  role={gateFeedback.commandsEnabled ? 'status' : undefined}
                  className={
                    gateFeedback.commandsEnabled &&
                    !pauseNotice &&
                    !crew.explained &&
                    !(crew.waitingFor && crew.gate !== commandGate)
                      ? 'p-2 text-sm'
                      : 'sr-only'
                  }
                >
                  {gate.reason}
                </p>
              )}
              {!pauseNotice && deviceNews}
              {errorToast}
            </>
          }
        />
      </div>
      {pauseOverlay ? (
        <BattleViewer.Provider value={handoff ? null : localSide}>
          {pauseOverlay}
        </BattleViewer.Provider>
      ) : (
        handoff
      )}
    </section>
  );
}

const NO_EVENTS: readonly IGameEvent[] = [];

/** A mission has no lobby: the players are side by side against the computer. */
const MISSION_SIDE_NAMES = {
  [GameSide.Player]: 'Your Company',
  [GameSide.Opponent]: 'The Enemy',
};

/** What the lobby calls the sides, for example Alpha and Bravo. */
function sideNamesOf(
  seats: readonly IMatchSeat[],
): Readonly<Partial<Record<GameSide, string>>> {
  return Object.fromEntries(
    Array.from(
      battleSidesOfSeats(seats.filter(isPlayingSeat)),
      ([name, side]) => [side, name],
    ),
  );
}

const LIVE_CLIENT_LIFECYCLE: IClientLifecycleState = {
  blockedBySequenceCollision: false,
  pendingIntentCount: 0,
  ready: true,
  reconnectScheduled: false,
  recoveringFromGap: false,
};

function firstOccupiedHumanPlayerId(
  seats: readonly IMatchSeat[],
): string | null {
  return (
    seats.find((seat) => seat.kind === 'human' && seat.occupant)?.occupant
      ?.playerId ?? null
  );
}
