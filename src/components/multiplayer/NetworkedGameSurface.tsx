import React, { useCallback, useMemo, useRef, useState } from 'react';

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
 * Per `complete-multiplayer-game-surface`: this component replaces the
 * lobby page's `active`-state placeholder. It renders the tactical map
 * from a client mirror `IGameSession` (D2) built solely from the server
 * `Event` stream, collects the local player's actions as `IGameIntent`s
 * and forwards them over the existing WebSocket (D3), gates the
 * intent-producing controls by turn ownership (D4), tolerates fog-
 * redacted events without crashing (D5), and surfaces the connection-
 * lifecycle states the server broadcasts (D6).
 *
 * The surface NEVER runs engine resolution — the mirror updates only
 * when the server's broadcast `Event` arrives. An out-of-phase or
 * unauthorized action is rejected by the server with an `Error`
 * envelope, surfaced here as a non-fatal toast (D3).
 */
import type {
  IGameEvent,
  IGameIntent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IWentBackTo } from '@/types/multiplayer/Protocol';

import { BattleEventAnnouncer } from '@/components/gameplay/BattleEventAnnouncer';
import { BattleSidesProvider } from '@/components/gameplay/battleSidesContext';
import { useBattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { KeptLogContext } from '@/components/gameplay/effects/pastEvents';
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import { PhaseBanner } from '@/components/gameplay/PhaseBanner';
import { soleOpponentName } from '@/components/gameplay/serverBattle/opponentName';
import { ServerBattle } from '@/components/gameplay/serverBattle/ServerBattle';
import { freeForAllName } from '@/components/gameplay/sideLook';
import { deriveLabelNames } from '@/components/gameplay/tabletop/labelNames';
import {
  turnInstruction,
  turnStage,
} from '@/components/gameplay/turnSequence/turnPresentation';
import { VolleyReview } from '@/components/gameplay/turnSequence/TurnReadout';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { Notice } from '@/components/ui';
import { projectActiveUnitId } from '@/hooks/gameplay/phaseQueueProjection';
import { useHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
import { IntentNoticeKind } from '@/hooks/useMultiplayerSession';
import {
  buildNetworkedTacticalAuthorityProjection,
  extractPlayerSafeCommandResults,
} from '@/lib/command-screen';
import {
  concedeIntent,
  gmCorrectionIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { hostedBattleIntent } from '@/lib/multiplayer/hostedBattleIntent';
import { type NetworkedMovementCapabilities } from '@/lib/multiplayer/hostedMovementPlan';
import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { tacticalCommandAvailability } from '@/lib/multiplayer/tacticalCommandGate';
import {
  tacticalBoardLifecycle,
  deriveTacticalWireFacts,
} from '@/lib/multiplayer/tacticalLifecycleState';
import {
  activeLocalOrderId,
  awaitedCommanders,
  deriveTurnOwnership,
  localSideFromSeats,
} from '@/lib/multiplayer/turnOwnership';
import {
  GameEventType,
  canLocalPeerControlSide,
  GameSide,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';
import { isTokenVisibleToViewer } from '@/utils/gameplay/viewerTokenVisibility';

import type { ConfirmGmRewind } from './GmRewindPreviewDialog';
import type { GmRewindPreviewOutcome } from './gmRewindPreviewPhrasing';

import { GameMasterReveal } from './GameMasterReveal';
import { knownBoard } from './knownBoard';
import { MatchResult } from './MatchResult';
import { NetworkedBattleHistory } from './NetworkedBattleHistory';
import { NetworkedBattleHud } from './NetworkedBattleHud';
import { NetworkedActionBar } from './NetworkedGameSurface.actionbar';
import {
  NETWORKED_ACTION_REFUSAL_ID,
  networkedOrderAvailability,
} from './NetworkedGameSurface.actionContext';
import {
  AwaitedPlayers,
  AwayNotices,
  MarkAwayList,
  useBackByAnyAction,
  type IAwayProps,
} from './NetworkedGameSurface.away';
import { markBoardSelection } from './NetworkedGameSurface.boardMarks';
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
  NetworkedMoveOverlay,
  NetworkedMovePanel,
} from './NetworkedGameSurface.moveLayers';
import { useNetworkedMovePlanner } from './NetworkedGameSurface.movePlanner';
import {
  IntentErrorToast,
  MatchClosedPanel,
  MatchLoadingState,
  MatchPauseOverlay,
  MissionTakeOver,
  SpectatorIndicator,
} from './NetworkedGameSurface.overlays';
import {
  MatchGmTools,
  NetworkedAuthorityStrip,
  NetworkedCommandResultFeed,
  SelectionSummary,
} from './NetworkedGameSurface.panels';
import {
  sequencedActivationKey,
  useActivationScoped,
  useActivationTarget,
} from './NetworkedGameSurface.targetScope';
import {
  UnitControlNotice,
  useCrewCommand,
} from './NetworkedGameSurface.unitControl';
import { MenuOutlet } from './NetworkedMenuOutlet';
import { networkedResultControls } from './NetworkedResultControls';
import {
  PassScreen,
  SharedTurn,
  useSharedScreen,
  type ISharedScreen,
} from './sharedScreen';
import { ViewerSideLabel } from './SidePanel';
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
 *   - `MatchClosedPanel` once the server sends `Close`.
 *   - otherwise the tactical map + `PhaseBanner` + `NetworkedActionBar`,
 *     with the `MatchPauseOverlay` layered on top while paused.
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
  return (
    <Notice tone="info" className="!bg-surface-base">
      {children}
    </Notice>
  );
}

/** Match Details displays the live status while open. Keep it available
 * to screen readers on the board when the panel is closed. */
function BoardStatus({
  quiet,
  children,
}: React.PropsWithChildren<{ readonly quiet: boolean }>): React.ReactNode {
  const surface = useBattleSurface();
  if (quiet && surface?.panel === 'details') return null;
  return <div className={quiet ? 'sr-only' : undefined}>{children}</div>;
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
  spectator = false,
  verifiedLocalSide,
  unitOwners,
  movementCapabilities,
}: INetworkedGameSurfaceProps & {
  /** Set for a player with several sides: whose board this is now. */
  readonly shared: ISharedScreen | null;
  readonly rewind: IGmRewindFlow;
  readonly sideNames: Readonly<Partial<Record<GameSide, string>>>;
}): React.ReactElement {
  // Map-selection state owned here so the action bar stays a controlled
  // presentational component (D3 — the surface is the single source of
  // selection truth).
  const [historyCollapsed, setHistoryCollapsed] = useState(true);
  const [voteRow, setVoteRow] = useState<HTMLDivElement | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  // Somebody who watches and holds the whole record is the game master of a
  // match with hidden information. For them nothing on the board is hidden.
  const seesAll =
    spectator &&
    receivedSession?.config.fogOfWar === true &&
    !receivedSession.currentState.fogView;
  // A host who holds no side runs the battle: they may correct it, hidden
  // information or not. The server asks again at every correction.
  const runsBattle =
    spectator &&
    hostPlayerId === playerId &&
    (seesAll || receivedSession?.config.fogOfWar !== true);
  const mirrorSession = useMemo(
    () =>
      seesAll && receivedSession
        ? {
            ...receivedSession,
            config: { ...receivedSession.config, fogOfWar: false },
          }
        : receivedSession,
    [seesAll, receivedSession],
  );
  const alternating = mirrorSession?.currentState.sequencedTurns;
  // A planned destination belongs to one sequenced activation, like the
  // target, and is forgotten when it ends; legacy play scopes it per turn.
  const activationKey = sequencedActivationKey(mirrorSession);
  const [selectedHex, setSelectedHex] = useActivationScoped<IHexCoordinate>(
    activationKey ?? `turn|${mirrorSession?.currentState.turn ?? 0}`,
  );
  const [targetUnitId, setTargetUnitId] = useActivationTarget(mirrorSession);

  const localSide = useMemo(
    () =>
      spectator
        ? null
        : (shared?.side ??
          verifiedLocalSide ??
          localSideFromSeats(seats, playerId)),
    [spectator, shared?.side, verifiedLocalSide, seats, playerId],
  );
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
    if (
      !gate.available ||
      !alternating ||
      status === 'ready' ||
      status === 'paused'
    )
      return gate;
    return {
      available: false,
      reason:
        status === 'connecting'
          ? 'Connecting to the match. Orders resume when the board is ready.'
          : 'The match connection is unavailable. Reconnect to issue orders.',
    } as const;
  }, [tacticalLifecycle, alternating, status]);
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
  // `status === 'paused'` is kept as its own arm rather than folded into
  // the gate. It is a MATCH fact (a peer dropped, the server paused the
  // match) and it drives the pause OVERLAY as well as the controls; the
  // gate answers a different question - whether this client's view is
  // authoritative enough to command from. `blocked` appears on both
  // sides because the gate refuses it too, and the overlay-side arm is
  // what keeps the map covered.
  const interactionPaused =
    status === 'paused' || tacticalLifecycle.state === 'blocked';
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
  const boardActorId = alternating
    ? activeLocalOrderId(mirrorSession, localSide)
    : spectator
      ? null
      : selectedUnitId;
  const boardTargetId = spectator ? null : targetUnitId;
  const mapTokens = useMemo(
    () =>
      markBoardSelection(
        hexMapState.tokens,
        boardActorId,
        boardTargetId,
        mirrorSession?.currentState.phase,
      ),
    [
      hexMapState.tokens,
      boardActorId,
      boardTargetId,
      mirrorSession?.currentState.phase,
    ],
  );

  // Keep the seated board mounted through the last volley. A completed
  // game is still available for inspection until the server closes it.
  const completed = mirrorSession?.currentState.status === GameStatus.Completed;
  // Somebody who watches gets a player's board without the orders. With hidden
  // information it holds only what both sides know, as the server composed it.
  const sharedWatcher = spectator && fitViewport;
  const sharedPlayer =
    alternating &&
    (sharedWatcher || (!spectator && localSide !== null)) &&
    (mirrorSession?.currentState.status === GameStatus.Active || completed) &&
    (fitViewport || !!verifiedLocalSide);
  // The delivery log can still contain the seed stripped by display hydration.
  // The board must use the history paired with the mirror's state.
  const playerSession = sharedPlayer ? mirrorSession : null;
  // Only the rendered planner should build a grid and price movement.
  const planner = useNetworkedMovePlanner({
    session: sharedPlayer ? null : mirrorSession,
    tokens: hexMapState.tokens,
    viewer: localSide,
    spectator,
    capabilities: movementCapabilities,
    destination: selectedHex,
  });

  const ownsUnit = useCallback(
    (unitId: string) => {
      const side = mirrorSession?.currentState.units[unitId]?.side;
      if (!mirrorSession || side === undefined) return false;
      return localSide !== null
        ? side === localSide
        : canLocalPeerControlSide(mirrorSession, playerId, side);
    },
    [localSide, mirrorSession, playerId],
  );
  const commandsUnit = useCallback(
    (unitId: string) => !spectator && ownsUnit(unitId) && crew.commands(unitId),
    [crew, ownsUnit, spectator],
  );

  // Token-click selection: a token the local side owns becomes the
  // selected unit; an enemy token becomes the attack target. The gate
  // is the same `canLocalPeerControlSide` the single-player combat UI
  // uses — fail-closed when the unit's side is unknown.
  const handleTokenClick = useCallback(
    (unitId: string) => {
      if (!mirrorSession) return;
      if (!mirrorSession.currentState.units[unitId]) return;
      if (ownsUnit(unitId)) {
        // A teammate's unit is neither yours to order nor a target.
        if (!crew.commands(unitId)) return;
        setSelectedUnitId(unitId);
        setSelectedHex(null);
      } else {
        setTargetUnitId(unitId);
      }
    },
    [crew, mirrorSession, ownsUnit, setSelectedHex, setTargetUnitId],
  );

  const handleHexClick = useCallback(
    (hex: IHexCoordinate) => setSelectedHex(hex),
    [setSelectedHex],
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
  if (status === 'closed' && closedInfo) {
    return (
      <>
        {watchTitle}
        {roomHeader}
        <MatchClosedPanel
          info={closedInfo}
          showHubLink={!roomHeader}
          result={
            mirrorSession?.currentState.result && (
              <MatchResult
                homeGuest={homeGuest}
                session={mirrorSession}
                side={localSide}
                sideNames={sideNames}
              />
            )
          }
        />
        {review}
      </>
    );
  }

  // Until the seed `GameCreated` event has rebuilt the mirror, the
  // board cannot render — show the loading state (task 3.3).
  if (!mirrorSession) {
    return (
      <>
        {watchTitle}
        {roomHeader}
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
  const isPlayerTurn = ownership.canAct;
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
      matchOptions={
        !handoff &&
        !unitOwners && (
          <>
            {concession}
            {localSide !== null && crew.concession.kind !== 'open' && (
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
      seats={seats}
      markedPlayerId={away?.marked.includes(playerId) ? playerId : undefined}
    >
      {deviceNews}
      {hostNews && (
        <Notice tone="info" className="mt-2">
          {hostNews}
        </Notice>
      )}
      {handoff ??
        (unitOwners ? (
          onAway &&
          hostPlayerId === playerId && (
            <MissionTakeOver
              pendingSlots={pauseNotice.pendingSlots}
              hostPlayerId={playerId}
              onTakeOver={(slotId) => onAway({ kind: 'TakeOver', slotId })}
              owners={unitOwners}
              units={state.units}
              unitName={(unitId) => unitNames.get(unitId)?.full ?? 'a unit'}
            />
          )
        ) : (
          <AwaitedPlayers
            {...awayProps}
            pendingSlots={pauseNotice.pendingSlots}
          />
        ))}
    </MatchPauseOverlay>
  );

  // ---------------------------------------------------------------------------
  // Playable surface
  // ---------------------------------------------------------------------------

  // A campaign mission has no result card and keeps the plain side names.
  const wonBy = unitOwners ? undefined : sideNames;
  const finished = completed && fitViewport;
  const phase = (
    <PhaseBanner
      compact={fitViewport}
      viewerSide={localSide}
      phase={state.phase}
      turn={state.turn}
      activeSide={
        alternating
          ? ownership.activeSide
          : (ownership.activeSide ?? GameSide.Player)
      }
      phaseLabel={finished || alternating ? turnStage(state, wonBy) : undefined}
      turnLabel={
        finished
          ? 'Complete'
          : alternating &&
              !ownership.activeSide &&
              state.status === GameStatus.Active
            ? 'Phase ready'
            : undefined
      }
      isPlayerTurn={isPlayerTurn}
      statusText={
        !fitViewport && state.status === GameStatus.Completed
          ? 'Match complete'
          : undefined
      }
    />
  );
  const guidance =
    alternating &&
    state.status === GameStatus.Active &&
    crew.gate === commandGate
      ? turnInstruction(state, localSide)
      : undefined;
  const errorToast = intentError && !hostNews && (
    <IntentErrorToast
      kind={intentError.kind}
      code={intentError.code}
      reason={intentError.reason}
      order={intentError.order}
      completed={completed}
      gmTools={runsBattle && !completed}
      onDismiss={onClearIntentError}
    />
  );
  const boardNotices =
    !pauseNotice && historyCollapsed && deviceNews ? (
      <>
        {deviceNews}
        {errorToast}
      </>
    ) : (
      errorToast
    );
  const openVote = crew.owners.size > 0 && !paused && concession;
  // A fog watcher learns who stands in even when no units are visible.
  const showCrew = crew.owners.size > 0 || (spectator && !!state.fogView);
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
  const orders = (menuHost?: HTMLElement | null, detailsOnly = false) => (
    <>
      {spectator ? (
        <>
          <SpectatorIndicator compact={fitViewport} />
          {crew.leadsMission && !completed && (
            <MenuOutlet host={menuHost}>
              <ConcedeControl
                enabled={!paused && !crew.offline}
                authorityKey={mirrorSession.id + ':host'}
                onConcede={() =>
                  onSendGameIntent(
                    concedeIntent(playerId, { side: GameSide.Player }),
                  )
                }
              />
              {results.ruling}
            </MenuOutlet>
          )}
        </>
      ) : (
        <NetworkedActionBar
          detailsOnly={detailsOnly}
          menuHost={menuHost}
          session={mirrorSession}
          ownership={ownership}
          tokens={hexMapState.tokens}
          onTargetChange={setTargetUnitId}
          moveDraft={planner.draft}
          selectedUnitId={selectedUnitId}
          selectedHex={
            selectedHex ? { q: selectedHex.q, r: selectedHex.r } : null
          }
          targetUnitId={targetUnitId}
          paused={paused}
          commandGate={crew.gate}
          crew={crew}
          resultClaim={results.claim}
          sideName={shared ? freeForAllName(shared.side) : undefined}
          recoveryAction={tacticalLifecycle.recoveryAction ?? null}
          onSendIntent={onSendGameIntent}
        />
      )}
      {!detailsOnly && results.notice}
      {!alternating && !spectator && (
        <SelectionSummary
          selectedUnitId={selectedUnitId}
          targetUnitId={targetUnitId}
          phase={state.phase}
        />
      )}
    </>
  );
  const playsAsHost =
    authorityProjection.viewerRole === 'host-gm' && !spectator;
  // A host who only watches may go back in every battle. With hidden
  // information a host who plays would read the other side's orders in the
  // list of points, so they may not. The server refuses them too.
  const canRewind =
    (runsBattle && !completed && rewind.ask !== undefined) ||
    (playsAsHost && receivedSession?.config.fogOfWar !== true);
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
  const canCorrect = playsAsHost || (runsBattle && !completed);
  const gmTools = (
    <>
      {canRewind && (
        <NetworkedGmRewindControls rewind={rewind} paused={paused} />
      )}
      {(playsAsHost || (runsBattle && !crew.leadsMission)) &&
        !paused &&
        results.ruling}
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
  const details = (
    <>
      {!playerSession && presenceCheck}
      {!roomHeader && (
        <ModeAvailabilityNotice mode="hosted" compact={compactAvailability} />
      )}
      {!playerSession && authority}
      {playerSession && (canRewind || canCorrect) ? (
        <MatchGmTools>{gmTools}</MatchGmTools>
      ) : (
        gmTools
      )}
      <NetworkedCommandResultFeed results={commandResults} />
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
  if (playerSession && (localSide || sharedWatcher)) {
    const boardSide = localSide ?? GameSide.Player;
    const peer = mirrorSession.sideOwners?.[boardSide] ?? boardSide;
    const quiet = quietBattleStatus(feedback);
    const showStatus = !completed || feedback.state !== 'live';
    const lifecycle = (
      <TacticalLifecycleStateBanner
        posture={feedback}
        onReconnect={onReconnect}
      />
    );
    const choosingResult = !!state.customVictory && !completed && !spectator;
    return (
      <section
        data-testid="networked-game-surface"
        data-fit-viewport={fitViewport || undefined}
        className={fitViewport ? styles.room : 'relative h-[80dvh] min-h-80'}
      >
        <div
          data-testid="networked-map-viewport"
          data-presence-response={
            (showCrew && !paused && presenceResponse) || undefined
          }
          inert={Boolean(pauseNotice ?? shared?.onTakeOver)}
          // Nothing of the board may lie above the cover.
          className={`grid h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)] ${pauseNotice || handoff ? 'isolate' : ''} ${handoff ? 'invisible' : ''}`}
        >
          {/* Reserve room above the map for presence and handover messages.
              Movement costs stay on their hexes as the viewport resizes. */}
          <div className="mx-auto max-h-[25svh] w-full max-w-3xl overflow-y-auto [overflow-wrap:anywhere]">
            {crewNotice}
          </div>
          <ServerBattle
            session={playerSession}
            activeUnitId={projectActiveUnitId(playerSession)}
            playerSide={boardSide}
            watching={
              spectator && (
                <SpectatorIndicator compact gameMaster={runsBattle} />
              )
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
            opponentName={soleOpponentName({
              seats,
              session: playerSession,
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
            wentBackTo={wentBackTo}
            details={
              <aside
                data-testid="networked-surface-side"
                className={styles.matchDetails}
              >
                {!paused && roomHeader}
                {authority}
                {!shared && localSide && wonBy?.[localSide] && (
                  <ViewerSideLabel side={localSide} name={wonBy[localSide]} />
                )}
                {presenceCheck}
                {!choosingResult && guidance && <p>{guidance}</p>}
                {!completed && !spectator && orders(undefined, true)}
                {revealPanel}
                {details}
                {choosingResult && guidance && <p>{guidance}</p>}
                {quiet && showStatus && (
                  <div className={styles.quietStatus}>{lifecycle}</div>
                )}
              </aside>
            }
            notice={
              <>
                {/* A campaign mission shows its own result. */}
                {completed && !unitOwners && (
                  <MatchResult
                    homeGuest={homeGuest}
                    overBoard
                    session={mirrorSession}
                    side={spectator ? null : localSide}
                    sideNames={sideNames}
                  />
                )}
                {shared?.turnOf && !completed && (
                  <SharedTurn side={shared.turnOf} />
                )}
                {showStatus && (
                  <BoardStatus quiet={quiet}>{lifecycle}</BoardStatus>
                )}
                <MenuOutlet host={voteRow}>{openVote}</MenuOutlet>
                {results.notice}
                {/* The board and Match Details share a single description.
                    The live banner announces stream interruptions and the
                    waiting control already names the active teammate. */}
                {!gate.available && !spectator && (
                  <p
                    id={NETWORKED_ACTION_REFUSAL_ID}
                    role={gateFeedback.commandsEnabled ? 'status' : undefined}
                    className={
                      gateFeedback.commandsEnabled &&
                      !pauseNotice &&
                      !crew.explained &&
                      !(crew.waitingFor && crew.gate !== commandGate)
                        ? 'bg-tactical-surface mt-2 rounded-md p-2 text-sm'
                        : 'sr-only'
                    }
                  >
                    {gate.reason}
                  </p>
                )}
                {boardNotices}
              </>
            }
          />
          {/* Keep the inline decision in the battle context while reserving
              its own row below the map, clear of units and movement costs. */}
          <div
            ref={setVoteRow}
            className="mx-auto max-h-[40svh] w-full max-w-lg overflow-y-auto"
          />
        </div>
        {pauseOverlay || handoff}
      </section>
    );
  }
  const forecast = (
    <NetworkedMovePanel compact={fitViewport} planner={planner} />
  );
  const hud = fitViewport ? (
    <NetworkedBattleHud
      phase={phase}
      paused={Boolean(pauseNotice)}
      guidance={guidance}
      history={
        <NetworkedBattleHistory
          collapsed={historyCollapsed}
          onCollapsedChange={setHistoryCollapsed}
          session={mirrorSession}
          events={mirrorEvents}
          side={localSide}
          commands={commandsUnit}
          wentBackTo={wentBackTo}
        />
      }
      lifecycle={feedback}
      onReconnect={onReconnect}
      error={boardNotices}
      header={pauseNotice ? null : roomHeader}
      details={details}
      review={review}
      forecast={forecast}
      orders={orders}
    />
  ) : undefined;
  const board = (
    <div
      className={
        fitViewport
          ? styles.board
          : 'border-border-theme relative overflow-hidden rounded-lg border'
      }
    >
      <div
        data-testid="networked-map-viewport"
        inert={Boolean(pauseNotice)}
        className={
          fitViewport
            ? 'h-full'
            : 'h-[max(16rem,52svh)] bg-slate-100 sm:h-[max(20rem,58svh)] lg:h-[max(28rem,calc(100svh-15rem))]'
        }
      >
        <HexMapDisplay
          className="h-full"
          mapId={`networked-match-${mirrorSession.id}`}
          projectionMode={fitViewport && alternating ? 'tabletop' : undefined}
          edgeControls={fitViewport}
          defaultFrameKey={fitViewport ? activationKey : null}
          overlayChildren={hud}
          radius={hexMapState.mapRadius > 0 ? hexMapState.mapRadius : 8}
          tokens={mapTokens}
          hexTerrain={hexMapState.hexTerrain}
          objectives={state.objectives}
          mission={state.mission}
          events={mirrorEvents}
          movementRange={planner.context ? planner.range : undefined}
          movementBands={planner.bands}
          svgOverlayChildren={
            <NetworkedMoveOverlay
              state={state}
              events={mirrorEvents}
              tokens={mapTokens}
              friendlySide={localSide ?? GameSide.Player}
              planner={planner}
            />
          }
          spectator={spectator}
          selectedHex={spectator ? null : selectedHex}
          draftFacing={
            planner.preview?.kind === 'accepted'
              ? planner.draft?.facing
              : undefined
          }
          targetUnitId={boardTargetId}
          friendlySide={localSide ?? GameSide.Player}
          onHexClick={spectator ? undefined : handleHexClick}
          onTokenClick={spectator ? undefined : handleTokenClick}
        />
        <BattleEventAnnouncer
          sessionId={mirrorSession.id}
          events={mirrorEvents}
          tokens={hexMapState.tokens}
          // Until the replay has landed, what arrives is history.
          live={status === 'ready' || status === 'paused'}
        />
      </div>
      {pauseOverlay}
    </div>
  );
  if (fitViewport)
    return (
      <BattleSidesProvider units={mirrorSession.units}>
        <section
          data-testid="networked-game-surface"
          data-fit-viewport="true"
          className={styles.room}
        >
          {watchTitle}
          {board}
        </section>
      </BattleSidesProvider>
    );
  return (
    <BattleSidesProvider units={mirrorSession.units}>
      <section
        data-testid="networked-game-surface"
        className="relative grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start"
      >
        <div className="flex min-w-0 flex-col gap-2">
          {phase}
          {guidance && (
            <p className="text-text-theme-secondary text-sm">{guidance}</p>
          )}
          {board}
          <div
            data-testid="networked-action-dock"
            className="border-border-theme bg-surface-base/95 sticky bottom-0 z-20 flex max-h-[45svh] flex-col gap-2 overflow-y-auto rounded-lg border p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur sm:p-3"
          >
            <TacticalLifecycleStateBanner
              posture={feedback}
              onReconnect={onReconnect}
            />
            {crewNotice}
            {openVote}
            {boardNotices}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {orders()}
            </div>
          </div>
          {forecast}
        </div>
        <aside
          data-testid="networked-surface-side"
          aria-label="Match Details"
          className="flex min-w-0 flex-col gap-3 lg:max-h-[calc(100svh-6rem)] lg:overflow-y-auto"
        >
          {review}
          {revealPanel}
          {details}
        </aside>
      </section>
    </BattleSidesProvider>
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

export default NetworkedGameSurface;
