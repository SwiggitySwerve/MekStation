/**
 * Multiplayer lobby room-code surface.
 */
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useState } from 'react';

import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { BattleHomeDoor } from '@/components/multiplayer/BattleHomeDoor';
import { DamagedMatch } from '@/components/multiplayer/DamagedMatch';
import { HomeDoorControl } from '@/components/multiplayer/HomeDoorControl';
import { LobbyMenu } from '@/components/multiplayer/LobbyMenu';
import { LobbyPanel } from '@/components/multiplayer/LobbyPanel';
import {
  NetworkedGameSurface,
  usePreloadedGameSurface,
} from '@/components/multiplayer/NetworkedGameSurfaceLoader';
import { ReplayReloadRequired } from '@/components/multiplayer/ReplayReloadRequired';
import { RoomCode } from '@/components/multiplayer/RoomCode';
import { useForgetNotice } from '@/components/multiplayer/useHomeDoor';
import { Button, buttonClasses, LoadingState, Notice } from '@/components/ui';
import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';
import {
  SIGN_IN_EXPIRED,
  SIGN_IN_REFUSED,
  type MatchLoadFailure,
} from '@/lib/multiplayer/client';
import { buildWsUrl, mintToken } from '@/lib/multiplayer/client/playerToken';
import { MATCH_LOAD_FAILED_TEXTS } from '@/lib/multiplayer/tacticalLifecycleState';
import { fieldCommands, matchUnitOwners } from '@/lib/multiplayer/unitCommand';
import { BackToGame } from '@/pages-modules/multiplayer/BackToGame';
import { HomeDoorReturn } from '@/pages-modules/multiplayer/HomeDoorReturn';
import {
  LobbyMatchFrame,
  LobbyMatchHeader,
  MatchPageHeader,
  MatchSignIn,
  signInEndedText,
} from '@/pages-modules/multiplayer/LobbyMatchFrame';
import {
  clearMultiplayerTokenCredential,
  readLaunchedMatchId,
  readMultiplayerMatchId,
  readMultiplayerToken,
  storeLaunchedMatch,
  storeMultiplayerToken,
} from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import { useDeviceSignIn } from '@/pages-modules/multiplayer/useDeviceSignIn';
import { useGmRewindProducers } from '@/pages-modules/multiplayer/useGmRewindProducers';
import { useGuestReconnect } from '@/pages-modules/multiplayer/useGuestReconnect';
import { useLobbyBattleRoster } from '@/pages-modules/multiplayer/useLobbyMovementCapabilities';
import { usePlayerSession } from '@/pages-modules/multiplayer/usePlayerSession';
import { ensureNoPassword } from '@/stores/useIdentityStore';
import { GameStatus } from '@/types/gameplay/GameSessionInterfaces';
import { isAtHomeDoor } from '@/utils/browserPage';
import { readJson, requestOk, sendRequest } from '@/utils/loadJson';

interface IInviteResolution {
  readonly matchId: string;
  /** A home guest already knows the match. The socket supplies its status. */
  readonly status?: 'lobby' | 'active' | 'completed';
}

interface IResolveError {
  /** The server knows no such invite, so asking again changes nothing. */
  readonly missing: boolean;
  readonly message: string;
}

const RESULT_MISSED =
  'The battle is over, but its result did not reach this page. The host can show it to you.';

const INVITE_FAILED = 'The invite could not be opened';

/**
 * A running match has no room code any more. Its players return by its id,
 * which is a UUID, in the place of the code.
 */
const isMatchId = (room: string): boolean =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(room);

function useInviteResolution(roomCode: string | null): {
  readonly resolution: IInviteResolution | null;
  readonly resolveError: IResolveError | null;
  /** Asks for the invite again; a page reload would forget the sign-in. */
  readonly askAgain: () => void;
} {
  const [resolution, setResolution] = useState<IInviteResolution | null>(null);
  const [resolveError, setResolveError] = useState<IResolveError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!roomCode) return;
    // HomeDoorGuest has just bound this sign-in to one game. A second
    // invite lookup by code could point at another lobby after launch.
    const guestMatch = isAtHomeDoor() && readMultiplayerMatchId(roomCode);
    if (guestMatch) {
      setResolution({ matchId: guestMatch });
      return;
    }
    // No invite names a running match, so a reload does not ask for one.
    const running = isMatchId(roomCode)
      ? roomCode
      : readLaunchedMatchId(roomCode);
    if (running) {
      setResolution({ matchId: running, status: 'active' });
      return;
    }
    let cancelled = false;
    setResolveError(null);
    void (async () => {
      try {
        const res = await sendRequest(
          INVITE_FAILED,
          `/api/multiplayer/invites/${encodeURIComponent(roomCode)}`,
        );
        if (cancelled) return;
        if (res.status === 404) {
          // The invite deliberately stops resolving once the match goes
          // active - but a party to the match still knows its matchId
          // from the stored identity, so a mid-match reload resumes
          // instead of dead-ending (umbrella 6.4). A stranger with the
          // dead code and no stored identity still sees not-found.
          const storedMatchId = readMultiplayerMatchId(roomCode);
          if (storedMatchId) {
            setResolution({ matchId: storedMatchId, status: 'active' });
            return;
          }
          setResolveError({
            missing: true,
            message: 'Room Code Not Found or Expired',
          });
          return;
        }
        const data = await readJson<IInviteResolution>(INVITE_FAILED, res);
        if (!cancelled) setResolution(data);
      } catch (e) {
        if (!cancelled) {
          setResolveError({
            missing: false,
            message: (e as Error).message,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [roomCode, attempt]);

  return {
    resolution,
    resolveError,
    askAgain: () => setAttempt(attempt + 1),
  };
}

function useAutoOccupySeat(
  session: ReturnType<typeof useMultiplayerSession>,
  tokenState: MultiplayerTokenState | null,
): void {
  useEffect(() => {
    if (!session.lobbyState || !tokenState) return;
    // The host got a seat with the match. Without one they left it on purpose.
    if (session.lobbyState.hostPlayerId === tokenState.token.playerId) return;
    const ownSeat = session.lobbyState.seats.find(
      (s) => s.occupant?.playerId === tokenState.token.playerId,
    );
    if (ownSeat) return;
    const target = session.lobbyState.seats.find(
      (s) => s.kind === 'human' && !s.occupant,
    );
    if (!target) return;
    session.sendIntent({ kind: 'OccupySeat', slotId: target.slotId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.lobbyState?.seats.length, tokenState?.token.playerId]);
}

/** Ends the lobby for everybody; only the server's host may. */
async function endLobby(matchId: string, wireToken: string): Promise<void> {
  await requestOk(
    'The lobby could not be ended',
    `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${wireToken}` } },
  );
}

function LobbyResolveError({
  error,
  onRetry,
}: {
  readonly error: IResolveError;
  readonly onRetry: () => void;
}): React.ReactElement {
  return (
    <div className="text-text-theme-primary page-edges py-6 *:max-w-2xl">
      {error.missing ? (
        <MatchPageHeader
          title={error.message}
          recovery={
            <div className="mt-3 mb-6">
              <p className="mb-3 text-sm text-balance">
                Already playing? Sign in if asked, then choose Return or Resume
                Battle.
              </p>
              <Link href="/multiplayer" className={buttonClasses('primary')}>
                Find My Battle
              </Link>
            </div>
          }
        />
      ) : (
        <>
          <MatchPageHeader title="Could Not Open the Lobby" />
          <Notice
            action={
              <Button variant="primary" onClick={onRetry}>
                Try Again
              </Button>
            }
          >
            {error.message}
          </Notice>
        </>
      )}
    </div>
  );
}

/** The page goes on trying; the button, once offered, tries at once. */
function ConnectionLost({
  loadFailed = false,
  onReconnect,
}: {
  /** The server answered that it could not load the match. */
  readonly loadFailed?: MatchLoadFailure;
  readonly onReconnect: (() => void) | null;
}): React.ReactElement {
  return (
    <div id="connection-lost" className="mb-4">
      <Notice
        tone="warning"
        action={
          onReconnect && (
            <Button variant="secondary" onClick={onReconnect}>
              Reconnect
            </Button>
          )
        }
      >
        {loadFailed
          ? MATCH_LOAD_FAILED_TEXTS[loadFailed]
          : 'The connection was lost. Connecting again...'}
      </Notice>
    </div>
  );
}

function LobbyJoiningState({
  error,
  loadFailed = false,
  onReconnect,
}: {
  readonly loadFailed?: MatchLoadFailure;
  readonly error?: ReturnType<typeof useMultiplayerSession>['error'];
  readonly onReconnect: (() => void) | null;
}): React.ReactElement {
  return (
    <div className="text-text-theme-primary page-edges py-6 *:max-w-2xl">
      <MatchPageHeader title="Lobby" />
      {onReconnect || loadFailed ? (
        <ConnectionLost loadFailed={loadFailed} onReconnect={onReconnect} />
      ) : (
        <>
          <LoadingState message="Joining lobby..." />
          {error && <Notice className="mt-2">{error.reason}</Notice>}
        </>
      )}
    </div>
  );
}

/** The lobby is over for this player: the host ended it, or it is gone. */
function LobbyClosedState({
  byHost,
}: {
  readonly byHost: boolean;
}): React.ReactElement {
  return (
    <div
      data-testid="multiplayer-lobby-closed"
      className="text-text-theme-primary page-edges py-6 *:max-w-2xl"
    >
      <MatchPageHeader title="Lobby Ended" />
      <Notice tone="info">
        {byHost
          ? 'The host ended this lobby.'
          : 'This lobby is no longer on the server.'}{' '}
        Create a match or join another one.
      </Notice>
    </div>
  );
}

/**
 * Every seat is taken; one is free again when somebody leaves or the host
 * opens it. Someone who sat here reads first what happened to the seat.
 */
function LobbyFullState({
  lostSeat,
  replacedByHost,
  onRetry,
}: {
  /** The seat this player had, as it is now. */
  readonly lostSeat: IMatchSeat | undefined;
  /** The host changed the seat while this page was connected. */
  readonly replacedByHost: boolean;
  readonly onRetry: () => void;
}): React.ReactElement {
  let seatNews = 'Every seat is taken.';
  if (lostSeat?.kind === 'ai')
    seatNews = replacedByHost
      ? 'You no longer have a seat. The host gave it to the computer.'
      : 'You lost your seat. The computer has it now.';
  // The last list came before the loss, so it does not show who has the seat.
  else if (lostSeat) seatNews = 'You lost your seat.';
  return (
    <div
      data-testid="multiplayer-lobby-full"
      className="text-text-theme-primary page-edges py-6 *:max-w-2xl"
    >
      <MatchPageHeader title="Lobby Full" />
      <Notice
        tone="info"
        action={
          <Button variant="primary" onClick={onRetry}>
            Try Again
          </Button>
        }
      >
        {seatNews} Ask the host to open one, then try again.
        {/* Whoever came through the home door cannot open that page. */}
        {!isAtHomeDoor() &&
          ' Once the battle starts, you can watch it from the Multiplayer page.'}
      </Notice>
    </div>
  );
}

/** The server's word when a change by the host leaves a connected player out. */
const REPLACED_REASON = 'membership revoked';

/** And to anybody who comes, or comes back, without a seat. */
const NO_SEAT_REASONS: readonly string[] = [
  'not an active member of this match',
  REPLACED_REASON,
];

/** True from the launch on. A finished battle stays: its result is read here. */
function hasLaunched(lobby: ILobbyUpdated | null): boolean {
  return lobby !== null && lobby.status !== 'lobby';
}

/** Keep the host's one network control with the player who needs it. */
function homeNetworkPlacement({
  lobbyState,
  pausedInfo,
  mirrorSession,
  status,
}: ReturnType<typeof useMultiplayerSession>):
  | 'pause'
  | 'board'
  | 'menu'
  | 'stand-in' {
  if (lobbyState?.status !== 'active') return 'menu';
  if (pausedInfo && pausedInfo.pendingSlots.length > 0)
    return status === 'paused' && mirrorSession ? 'pause' : 'board';
  // The battle can continue with a substitute while a friend is away.
  if (
    mirrorSession &&
    fieldCommands(
      matchUnitOwners(lobbyState, mirrorSession.units),
      mirrorSession.currentState.units,
    ).some(({ owner, commander }) => commander !== owner)
  )
    return 'stand-in';
  return 'menu';
}

/**
 * True when the server refused a player without a seat: a newcomer, or one the
 * host replaced. While the match is a lobby it does so only when no seat is open.
 */
function isLobbyFull(
  session: ReturnType<typeof useMultiplayerSession>,
  resolution: IInviteResolution | null,
): boolean {
  return (
    !!resolution &&
    (resolution.status === 'lobby' || resolution.status === undefined) &&
    !hasLaunched(session.lobbyState) &&
    session.closedInfo?.code === 'AUTH_REJECTED' &&
    NO_SEAT_REASONS.includes(session.closedInfo.reason ?? '')
  );
}

export default function LobbyPage(): React.ReactElement {
  usePreloadedGameSurface();
  const router = useRouter();
  const roomCode =
    typeof router.query.roomCode === 'string' ? router.query.roomCode : null;
  if (!roomCode) return <LoadingState />;
  // The page stays mounted when only the code in the address changes. The
  // invite, connection, seat and sign-in below belong to one room.
  return <LobbyRoom key={roomCode} roomCode={roomCode} />;
}

function LobbyRoom({
  roomCode,
}: {
  readonly roomCode: string;
}): React.ReactElement {
  const router = useRouter();
  const { resolution, resolveError, askAgain } = useInviteResolution(roomCode);
  const [atDoor] = useState(isAtHomeDoor);
  const [pendingRequest, setPendingRequest] = useState(false);
  const [networkDetails, setNetworkDetails] = useState<HTMLDivElement | null>(
    null,
  );
  // Someone who signed in on the Multiplayer page is not signed in again.
  const [signedIn, setSignedIn] = usePlayerSession();
  const [tokenState, setTokenState] = useState(signedIn);
  // Cold-reload resume (umbrella 6.4): the minted identity survives a
  // hard reload in sessionStorage, so a mid-match refresh rejoins the
  // live session instead of falling back to the password prompt. An
  // expired or refused restored token surfaces through the session's
  // normal error state rather than being pre-judged here.
  useEffect(() => {
    if (tokenState !== null) return;
    const restored = readMultiplayerToken(roomCode);
    if (restored) setTokenState(restored.state);
  }, [roomCode, tokenState]);
  // Persist the resolved matchId beside the identity the moment both
  // exist, so the post-active reload can name its match (see the 404
  // fallback in useInviteResolution).
  useEffect(() => {
    if (!roomCode || !tokenState || !resolution) return;
    storeMultiplayerToken(roomCode, tokenState, resolution.matchId);
  }, [roomCode, tokenState, resolution]);
  // A lobby that never opened leaves no sign-in behind in this tab.
  useEffect(() => {
    if (roomCode && resolveError && !readMultiplayerMatchId(roomCode))
      clearMultiplayerTokenCredential(roomCode);
  }, [roomCode, resolveError]);
  const [authError, setAuthError] = useState<string | null>(null);
  // A server that refused a sign-in would refuse the next one too.
  const [refused, setRefused] = useState(false);
  const signIn = useCallback(
    (auth: MultiplayerTokenState) => {
      if (roomCode)
        storeMultiplayerToken(roomCode, auth, resolution?.matchId ?? null);
      setAuthError(null);
      setSignedIn(auth);
      setTokenState(auth);
    },
    [roomCode, resolution, setSignedIn],
  );
  const { asksPassword, problem } = useDeviceSignIn(
    !tokenState && !refused && resolution !== null && !atDoor,
    signIn,
  );

  const wsUrl = resolution ? buildWsUrl(resolution.matchId) : null;
  const auth = tokenState
    ? { playerId: tokenState.token.playerId, token: tokenState.token }
    : null;
  // The door no longer answers for a finished battle. Its result stays here.
  const [left, setLeft] = useState(false);
  const live = useMultiplayerSession(
    left ? null : wsUrl,
    resolution?.matchId ?? null,
    auth,
  );
  const hasResult =
    live.mirrorSession?.currentState.status === GameStatus.Completed;
  const session: typeof live = left
    ? {
        ...live,
        ...(hasResult
          ? { status: 'ready' }
          : { status: 'closed', closedInfo: { reason: RESULT_MISSED } }),
        error: null,
        clientLifecycle: undefined,
        reconnectNow: null,
      }
    : live;
  useAutoOccupySeat(session, tokenState);
  const launchedMatchId = hasLaunched(session.lobbyState)
    ? session.lobbyState?.matchId
    : undefined;
  useEffect(() => {
    if (roomCode && launchedMatchId)
      storeLaunchedMatch(roomCode, launchedMatchId);
  }, [roomCode, launchedMatchId]);
  const ownSeat = session.lobbyState?.seats.find(
    (seat) => seat.occupant?.playerId === tokenState?.token.playerId,
  )?.slotId;
  const [lastSeat, setLastSeat] = useState(ownSeat);
  if (ownSeat !== undefined && ownSeat !== lastSeat) setLastSeat(ownSeat);
  const completed = session.lobbyState?.status === 'completed' || hasResult;
  const forgetNotice = useForgetNotice(
    launchedMatchId,
    !!session.pausedInfo?.pendingSlots.length,
  );
  const closedCode = session.closedInfo?.code;
  const [expiredGuest, setExpiredGuest] = useState<string>();
  const renew = useCallback((auth: MultiplayerTokenState) => {
    setExpiredGuest(undefined);
    setTokenState(auth);
  }, []);
  const doorProblem = useGuestReconnect({
    checking:
      atDoor &&
      (!!session.clientLifecycle?.reconnectScheduled || !!expiredGuest),
    matchId: resolution?.matchId,
    playerId: expiredGuest ?? tokenState?.token.playerId,
    onRenew: expiredGuest ? renew : undefined,
  });
  // Without the result, only a refusal ends the wait for it.
  if (completed && (hasResult ? doorProblem : doorProblem === 'refused'))
    setLeft(true);
  useEffect(() => {
    const signInEnded = signInEndedText(closedCode);
    if (!roomCode || !signInEnded || (atDoor && completed)) {
      return;
    }
    if (atDoor && closedCode === SIGN_IN_EXPIRED) {
      setExpiredGuest(readMultiplayerToken(roomCode)?.state.token.playerId);
    }
    clearMultiplayerTokenCredential(roomCode);
    setTokenState(null);
    setAuthError(signInEnded);
    setRefused(closedCode === SIGN_IN_REFUSED);
  }, [roomCode, closedCode, atDoor, completed]);

  const { rewindPoints, onPreviewRewind, onConfirmRewind } =
    useGmRewindProducers({
      matchId: resolution?.matchId ?? null,
      wireToken: tokenState?.wireToken ?? null,
    });
  const roster = useLobbyBattleRoster(
    session.mirrorSession,
    session.lobbyState?.seats,
    tokenState?.token.playerId,
  );

  const guestMatch =
    (typeof router.query.game === 'string' ? router.query.game : undefined) ??
    (isMatchId(roomCode) ? roomCode : undefined) ??
    resolution?.matchId ??
    readMultiplayerMatchId(roomCode) ??
    undefined;
  if (doorProblem && !completed)
    return (
      <HomeDoorReturn
        matchId={guestMatch}
        roomCode={roomCode}
        reason={doorProblem}
      />
    );
  if (atDoor && (refused || resolveError))
    return <HomeDoorReturn matchId={guestMatch} roomCode={roomCode} />;

  if (resolveError) {
    return <LobbyResolveError error={resolveError} onRetry={askAgain} />;
  }

  if (!tokenState) {
    if (atDoor && expiredGuest)
      return <LoadingState message="Waiting for the host..." />;
    if (atDoor)
      return (
        <Notice className="m-4" action={<BackToGame matchId={guestMatch} />}>
          {authError ?? 'Reconnect through the home network.'}
        </Notice>
      );
    if (!asksPassword && !refused && !problem)
      return <LobbyJoiningState onReconnect={null} />;
    return (
      <MatchSignIn
        title={isMatchId(roomCode) ? 'Your Match' : 'Lobby'}
        asksPassword={asksPassword === true}
        reason="Enter your vault password to connect. It shows the other players that it is you."
        action="Connect to Lobby"
        retryIdentity={asksPassword === null && !!problem && !authError}
        problem={authError ?? problem}
        onSignIn={async (password) => {
          signIn(
            await mintToken(
              password ||
                (await ensureNoPassword('Enter your vault password first.')),
            ),
          );
        }}
      >
        {!isMatchId(roomCode) && <RoomCode code={roomCode} />}
      </MatchSignIn>
    );
  }

  if (session.status === 'reload-required') return <ReplayReloadRequired />;

  if (session.closedInfo?.code === 'MATCH_QUARANTINED' && resolution)
    return (
      <DamagedMatch
        matchId={resolution.matchId}
        wireToken={tokenState.wireToken}
      />
    );

  if (isLobbyFull(session, resolution))
    return (
      <LobbyFullState
        lostSeat={session.lobbyState?.seats.find(
          (seat) => seat.slotId === lastSeat,
        )}
        replacedByHost={session.closedInfo?.reason === REPLACED_REASON}
        onRetry={() => router.reload()}
      />
    );

  const endedByHost = session.closedInfo?.reason === 'Match closed';
  if (
    session.status === 'closed' &&
    (!hasLaunched(session.lobbyState) || (atDoor && !completed)) &&
    (endedByHost || session.closedInfo?.code === 'UNKNOWN_MATCH')
  )
    return atDoor ? (
      <HomeDoorReturn matchId={guestMatch} reason="ended" />
    ) : (
      <LobbyClosedState byHost={endedByHost} />
    );

  if (!resolution || !session.lobbyState) {
    return (
      <LobbyJoiningState
        error={session.error}
        loadFailed={session.clientLifecycle?.loadFailed}
        onReconnect={session.reconnectNow}
      />
    );
  }

  const reconnecting = session.status !== 'ready';
  const lobbySeats = session.lobbyState.seats;
  const { playerId } = tokenState.token;

  // Room navigation lives in the menu while the map fills the viewport. Pregame
  // keeps the narrow lobby column and the application navigation.
  if (hasLaunched(session.lobbyState)) {
    const placement = completed ? 'board' : homeNetworkPlacement(session);
    const state = session.mirrorSession?.currentState;
    // An incomplete mirror has no result card.
    const exitLocation = state?.result ? 'result' : 'header';
    const homeDoor = (
      <BattleHomeDoor
        matchId={resolution.matchId}
        auth={tokenState}
        session={session}
        completed={completed}
        friendAway={!completed && placement !== 'menu'}
        waiting={placement === 'pause'}
        detailsHost={placement === 'stand-in' ? networkDetails : undefined}
        forgetNotice={forgetNotice}
      />
    );
    return (
      <LobbyMatchFrame>
        {(placement === 'board' || placement === 'stand-in') && homeDoor}
        <NetworkedGameSurface
          sessionError={session.error}
          homeGuest={atDoor}
          rejoin={placement === 'pause' && homeDoor}
          roomHeader={
            <>
              <LobbyMatchHeader
                finished={completed}
                finishedGuest={atDoor && completed ? exitLocation : undefined}
                roomCode={atDoor || isMatchId(roomCode) ? undefined : roomCode}
              />
              {placement === 'menu' && homeDoor}
              {placement === 'stand-in' && (
                <div className="contents" ref={setNetworkDetails} />
              )}
            </>
          }
          compactAvailability
          fitViewport
          mirrorSession={session.mirrorSession}
          mirrorEvents={session.mirrorEvents}
          seats={session.lobbyState.seats}
          playerId={tokenState.token.playerId}
          hostPlayerId={session.lobbyState.hostPlayerId}
          onAway={session.sendIntent}
          away={session.lobbyState.away}
          disconnectedSlots={session.lobbyState.disconnectedSlots}
          // A host without a side runs the battle and gives no unit orders.
          spectator={lobbySeats.some(
            (seat) =>
              seat.kind === 'spectator' && seat.occupant?.playerId === playerId,
          )}
          onRevealUnit={(unitId, detail, toSide) =>
            session.sendIntent({ kind: 'RevealUnit', unitId, detail, toSide })
          }
          status={session.status}
          pausedInfo={session.pausedInfo}
          closedInfo={session.closedInfo}
          onReconnect={session.reconnectNow}
          intentError={session.intentError}
          wentBackTo={session.wentBackTo}
          onClearIntentError={session.clearIntentError}
          onSendGameIntent={session.sendGameIntent}
          rewindPoints={rewindPoints}
          onPreviewRewind={onPreviewRewind}
          onConfirmRewind={onConfirmRewind}
          clientLifecycle={session.clientLifecycle}
          projectionSignal={session.projectionSignal}
          movementCapabilities={roster?.capabilities}
          playerAdapted={roster?.playerAdapted}
        />
      </LobbyMatchFrame>
    );
  }

  return (
    <div
      data-testid="multiplayer-lobby-page"
      data-layout="lobby"
      className="text-text-theme-primary page-edges flex min-h-full flex-col pt-4 *:max-w-4xl md:min-h-0 md:py-6 [&>fieldset>*]:max-w-4xl"
    >
      {reconnecting && (
        <ConnectionLost
          loadFailed={session.clientLifecycle?.loadFailed}
          onReconnect={session.reconnectNow}
        />
      )}
      {/* Nothing sent now would reach the server, so every control is off. */}
      <fieldset
        disabled={reconnecting}
        aria-describedby={reconnecting ? 'connection-lost' : undefined}
        className="contents"
      >
        <MatchPageHeader
          title="Lobby"
          menu={
            session.lobbyState.hostPlayerId === playerId && (
              <LobbyMenu
                roomCode={isMatchId(roomCode) ? undefined : roomCode}
                onEndLobby={async () => {
                  await endLobby(resolution.matchId, tokenState.wireToken);
                  await router.push('/multiplayer');
                }}
              />
            )
          }
        />
        {session.intentError?.reason && (
          <Notice
            className="mb-4"
            tone={session.intentError.kind ? 'info' : 'warning'}
          >
            {session.intentError.reason}
          </Notice>
        )}
        <LobbyPanel
          pendingRequest={pendingRequest}
          sharing={
            <HomeDoorControl
              onPendingChange={setPendingRequest}
              matchId={resolution.matchId}
              auth={tokenState}
              session={session}
            />
          }
          lobbyState={session.lobbyState}
          ownPicks={session.ownPicks}
          wireToken={tokenState.wireToken}
          myPlayerId={playerId}
          offline={reconnecting}
          onIntent={(intent) => {
            session.clearIntentError();
            session.sendIntent(intent);
          }}
          onLeave={() => {
            for (const { slotId, occupant } of lobbySeats)
              if (occupant?.playerId === playerId)
                session.sendIntent({ kind: 'LeaveSeat', slotId });
            void router.push('/multiplayer');
          }}
        />
      </fieldset>
    </div>
  );
}
