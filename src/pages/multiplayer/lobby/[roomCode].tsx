/**
 * Multiplayer lobby room-code surface.
 */
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';

import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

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
import { Button, Input, LoadingState, Notice } from '@/components/ui';
import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';
import { buildWsUrl, mintToken } from '@/lib/multiplayer/client/playerToken';
import {
  LobbyMatchFrame,
  LobbyMatchHeader,
  MatchPageHeader,
  sessionErrorNotice,
} from '@/pages-modules/multiplayer/LobbyMatchFrame';
import {
  clearMultiplayerTokenCredential,
  readMultiplayerMatchId,
  readMultiplayerToken,
  storeMultiplayerToken,
} from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import { useGmRewindProducers } from '@/pages-modules/multiplayer/useGmRewindProducers';
import { useLobbyBattleRoster } from '@/pages-modules/multiplayer/useLobbyMovementCapabilities';
import { usePlayerSession } from '@/pages-modules/multiplayer/usePlayerSession';
import { readJson, requestOk, sendRequest } from '@/utils/loadJson';

interface IInviteResolution {
  readonly matchId: string;
  readonly status: 'lobby' | 'active' | 'completed';
}

interface IResolveError {
  /** The server knows no such invite, so asking again changes nothing. */
  readonly missing: boolean;
  readonly message: string;
}

const INVITE_FAILED = 'The invite could not be opened';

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
            message: 'Invite code not found or expired',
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
    <div className="text-text-theme-primary mx-auto max-w-2xl px-4 pt-4 pb-8 md:pt-8">
      <MatchPageHeader
        title={error.missing ? 'Lobby Not Found' : 'Could Not Open the Lobby'}
      />
      <Notice
        action={
          !error.missing && (
            <Button variant="primary" onClick={onRetry}>
              Try Again
            </Button>
          )
        }
      >
        {error.message}
      </Notice>
    </div>
  );
}

function LobbyAuthPrompt({
  roomCode,
  password,
  authError,
  onPasswordChange,
  onSubmit,
}: {
  readonly roomCode: string;
  readonly password: string;
  readonly authError: string | null;
  readonly onPasswordChange: (password: string) => void;
  readonly onSubmit: () => void;
}): React.ReactElement {
  return (
    <div className="text-text-theme-primary mx-auto max-w-md px-4 pt-4 pb-8 md:pt-8">
      <MatchPageHeader title="Lobby">
        <RoomCode code={roomCode} />
      </MatchPageHeader>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Input
          type="password"
          required
          autoComplete="current-password"
          label="Vault Password"
          aria-describedby="password-reason"
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
        />
        <p
          id="password-reason"
          className="text-text-theme-secondary mt-2 text-sm"
        >
          Enter your vault password to connect. It shows the other players that
          it is you.
        </p>
        <Button
          type="submit"
          aria-describedby="password-reason"
          variant="primary"
          fullWidth
          className="mt-4"
          disabled={!password}
        >
          Connect to Lobby
        </Button>
        <Notice className="mt-2">{authError}</Notice>
      </form>
    </div>
  );
}

function LobbyJoiningState({
  error,
}: {
  readonly error?: ReturnType<typeof useMultiplayerSession>['error'];
}): React.ReactElement {
  return (
    <div className="text-text-theme-primary mx-auto max-w-2xl px-4 pt-4 pb-8 md:pt-8">
      <MatchPageHeader title="Lobby" />
      <LoadingState message="Joining lobby..." />
      {error && <Notice className="mt-2">{error.reason}</Notice>}
    </div>
  );
}

function LobbyUnavailableState({
  onReconnect,
}: {
  readonly onReconnect?: () => void;
}): React.ReactElement {
  return (
    <div
      data-testid="multiplayer-unavailable-panel"
      className="text-text-theme-primary mx-auto max-w-2xl px-4 pt-4 pb-8 md:pt-8"
    >
      <MatchPageHeader
        title={onReconnect ? 'Connection Lost' : 'Multiplayer Unavailable'}
      />
      <Notice
        tone="warning"
        action={
          onReconnect && (
            <Button variant="primary" onClick={onReconnect}>
              Reconnect
            </Button>
          )
        }
      >
        {onReconnect
          ? 'The server did not answer.'
          : 'The server could not open this lobby. Go back and enter the room code again.'}
      </Notice>
    </div>
  );
}

/** The host ended the lobby while this player was in it. */
function LobbyClosedState(): React.ReactElement {
  return (
    <div
      data-testid="multiplayer-lobby-closed"
      className="text-text-theme-primary mx-auto max-w-2xl px-4 pt-4 pb-8 md:pt-8"
    >
      <MatchPageHeader title="Lobby Ended" />
      <Notice tone="info">
        The host ended this lobby. Create a match or join another one.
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
      className="text-text-theme-primary mx-auto max-w-2xl px-4 pt-4 pb-8 md:pt-8"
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
        {seatNews} Ask the host to open one, then try again. Once the battle
        starts, you can watch it from the Multiplayer page.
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

/**
 * True when the server refused a player without a seat: a newcomer, or one the
 * host replaced. While the match is a lobby it does so only when no seat is open.
 */
function isLobbyFull(
  session: ReturnType<typeof useMultiplayerSession>,
  resolution: IInviteResolution | null,
): boolean {
  return (
    resolution?.status === 'lobby' &&
    session.lobbyState?.status !== 'active' &&
    session.closedInfo?.code === 'AUTH_REJECTED' &&
    NO_SEAT_REASONS.includes(session.closedInfo.reason ?? '')
  );
}

function lobbyFailure(
  session: ReturnType<typeof useMultiplayerSession>,
): 'binding' | 'retry-limit' | null {
  const reason = session.closedInfo?.reason ?? session.error?.reason ?? '';
  const normalizedReason = reason.toLowerCase();
  if (
    normalizedReason.includes('runtime-unavailable') ||
    normalizedReason.includes('bind-failed') ||
    normalizedReason.includes('dispatch-failed')
  ) {
    return 'binding';
  }
  if (session.closedInfo?.code === 'RECONNECT_LIMIT') {
    return 'retry-limit';
  }
  return null;
}

function isTerminalStaleCredentialRejection(
  closeCode: string | undefined,
  tokenState: MultiplayerTokenState | null,
): boolean {
  if (!tokenState || closeCode !== 'RECONNECT_LIMIT') {
    return false;
  }
  const expiresMs = Date.parse(tokenState.token.expiresAt);
  return Number.isFinite(expiresMs) && expiresMs <= Date.now();
}

export default function LobbyPage(): React.ReactElement {
  usePreloadedGameSurface();
  const router = useRouter();
  const roomCode =
    typeof router.query.roomCode === 'string' ? router.query.roomCode : null;

  const { resolution, resolveError, askAgain } = useInviteResolution(roomCode);
  // Someone who signed in on the Multiplayer page is not asked again.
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
  const [password, setPassword] = useState<string>('');
  const [authError, setAuthError] = useState<string | null>(null);

  const wsUrl = resolution ? buildWsUrl(resolution.matchId) : null;
  const auth = useMemo(
    () =>
      tokenState
        ? {
            playerId: tokenState.token.playerId,
            token: tokenState.token,
          }
        : null,
    [tokenState],
  );
  const session = useMultiplayerSession(
    wsUrl,
    resolution?.matchId ?? null,
    auth,
    { maxReconnectAttempts: 2 },
  );
  useAutoOccupySeat(session, tokenState);
  const ownSeat = session.lobbyState?.seats.find(
    (seat) => seat.occupant?.playerId === tokenState?.token.playerId,
  )?.slotId;
  const [lastSeat, setLastSeat] = useState(ownSeat);
  if (ownSeat !== undefined && ownSeat !== lastSeat) setLastSeat(ownSeat);
  const terminalStaleCredentialRejected = isTerminalStaleCredentialRejection(
    session.closedInfo?.code,
    tokenState,
  );
  useEffect(() => {
    if (!roomCode || !terminalStaleCredentialRejected) {
      return;
    }
    clearMultiplayerTokenCredential(roomCode);
    setTokenState(null);
  }, [roomCode, terminalStaleCredentialRejected]);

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

  if (!roomCode) {
    return <LoadingState />;
  }

  if (resolveError) {
    return <LobbyResolveError error={resolveError} onRetry={askAgain} />;
  }

  if (!tokenState) {
    return (
      <LobbyAuthPrompt
        roomCode={roomCode}
        password={password}
        authError={authError}
        onPasswordChange={setPassword}
        onSubmit={() => {
          setAuthError(null);
          void (async () => {
            try {
              const t = await mintToken(password);
              if (roomCode)
                storeMultiplayerToken(roomCode, t, resolution?.matchId ?? null);
              setSignedIn(t);
              setTokenState(t);
            } catch (e) {
              setAuthError(
                e instanceof Error ? e.message : 'Failed to mint token',
              );
            }
          })();
        }}
      />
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

  const failure = lobbyFailure(session);
  if (failure) {
    // Reuse cold resume only on an explicit retry. Stale credentials go
    // back to the vault prompt and terminal binding errors stay closed.
    const retry = failure === 'retry-limit' && !terminalStaleCredentialRejected;
    return (
      <LobbyUnavailableState
        onReconnect={retry ? () => router.reload() : undefined}
      />
    );
  }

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

  if (!resolution || !session.lobbyState) {
    return <LobbyJoiningState error={session.error} />;
  }

  if (
    session.status === 'closed' &&
    session.lobbyState.status !== 'active' &&
    session.closedInfo?.reason === 'Match closed'
  )
    return <LobbyClosedState />;

  const sessionNotice = sessionErrorNotice(session);
  const reconnecting = session.status !== 'ready';
  const lobbySeats = session.lobbyState.seats;
  const { playerId } = tokenState.token;
  const hasOpenSeat = lobbySeats.some(
    (seat) => seat.kind === 'human' && !seat.occupant,
  );

  // Room navigation lives in the menu while the map fills the viewport. Pregame
  // keeps the narrow lobby column and the application navigation.
  if (session.lobbyState.status === 'active') {
    return (
      <LobbyMatchFrame notice={sessionNotice}>
        <HomeDoorControl room={roomCode} auth={tokenState} session={session} />
        <NetworkedGameSurface
          roomHeader={<LobbyMatchHeader roomCode={roomCode} />}
          compactAvailability
          fitViewport
          mirrorSession={session.mirrorSession}
          mirrorEvents={session.mirrorEvents}
          seats={session.lobbyState.seats}
          playerId={tokenState.token.playerId}
          hostPlayerId={session.lobbyState.hostPlayerId}
          onTakeOver={(slotId) =>
            session.sendIntent({ kind: 'TakeOver', slotId })
          }
          onMarkSeatAi={(slotId) =>
            session.sendIntent({ kind: 'MarkSeatAi', slotId })
          }
          // A host without a side runs the battle and gives no unit orders.
          spectator={lobbySeats.some(
            (seat) =>
              seat.kind === 'spectator' && seat.occupant?.playerId === playerId,
          )}
          onRevealUnit={(unitId, detail) =>
            session.sendIntent({ kind: 'RevealUnit', unitId, detail })
          }
          status={session.status}
          pausedInfo={session.pausedInfo}
          closedInfo={session.closedInfo}
          intentError={session.intentError}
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
      className="text-text-theme-primary mx-auto flex min-h-full max-w-4xl flex-col px-4 pt-4 md:min-h-0 md:py-8"
    >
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
                onEndLobby={async () => {
                  await endLobby(resolution.matchId, tokenState.wireToken);
                  await router.push('/multiplayer');
                }}
              />
            )
          }
        >
          <RoomCode
            code={roomCode}
            note={
              !hasOpenSeat
                ? undefined
                : ownSeat === undefined &&
                    playerId !== session.lobbyState.hostPlayerId
                  ? 'The host can fill seats with AI.'
                  : 'Friends join with this code and get an open seat. The host can fill seats with AI.'
            }
          />
        </MatchPageHeader>
        {reconnecting && (
          <div id="connection-lost" className="mb-4">
            <Notice tone="warning">
              The connection was lost. Connecting again...
            </Notice>
          </div>
        )}
        <HomeDoorControl room={roomCode} auth={tokenState} session={session} />
        {session.intentError?.reason && (
          <Notice
            className="mb-4"
            tone={session.intentError.kind ? 'info' : 'warning'}
          >
            {session.intentError.reason}
          </Notice>
        )}
        <LobbyPanel
          lobbyState={session.lobbyState}
          ownPicks={session.ownPicks}
          myPlayerId={playerId}
          offline={reconnecting}
          onIntent={(intent) => {
            session.clearIntentError();
            session.sendIntent(intent);
          }}
          onLeave={() => {
            const ownSeat = lobbySeats.find(
              (seat) => seat.occupant?.playerId === playerId,
            );
            if (ownSeat)
              session.sendIntent({ kind: 'LeaveSeat', slotId: ownSeat.slotId });
            void router.push('/multiplayer');
          }}
        />
      </fieldset>
    </div>
  );
}
