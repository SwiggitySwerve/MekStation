/**
 * Multiplayer lobby room-code surface.
 */
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';

import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';

import { LobbyPanel } from '@/components/multiplayer/LobbyPanel';
import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import { ReplayReloadRequired } from '@/components/multiplayer/ReplayReloadRequired';
import { Button } from '@/components/ui/Button';
import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';
import { buildWsUrl, mintToken } from '@/lib/multiplayer/client/playerToken';
import {
  BackToMultiplayerLink,
  LobbyMatchFrame,
  LobbyMatchHeader,
  sessionErrorNotice,
} from '@/pages-modules/multiplayer/LobbyMatchFrame';
import {
  clearMultiplayerTokenCredential,
  readMultiplayerMatchId,
  readMultiplayerToken,
  storeMultiplayerToken,
} from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import { useGmCorrectionProducers } from '@/pages-modules/multiplayer/useGmCorrectionProducers';
import { useGmRewindProducers } from '@/pages-modules/multiplayer/useGmRewindProducers';
import { useLobbyBattleRoster } from '@/pages-modules/multiplayer/useLobbyMovementCapabilities';

interface IInviteResolution {
  readonly matchId: string;
  readonly status: 'lobby' | 'active' | 'completed';
}

function useInviteResolution(roomCode: string | null): {
  readonly resolution: IInviteResolution | null;
  readonly resolveError: string | null;
} {
  const [resolution, setResolution] = useState<IInviteResolution | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);

  useEffect(() => {
    if (!roomCode) return;
    let cancelled = false;
    setResolveError(null);
    void (async () => {
      try {
        const res = await fetch(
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
          setResolveError('Invite code not found or expired');
          return;
        }
        if (!res.ok) {
          const data = (await res.json()) as { error?: string };
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        const data = (await res.json()) as IInviteResolution;
        setResolution(data);
      } catch (e) {
        if (!cancelled) {
          setResolveError(
            e instanceof Error ? e.message : 'Failed to resolve invite',
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  return { resolution, resolveError };
}

function useAutoOccupySeat(
  session: ReturnType<typeof useMultiplayerSession>,
  tokenState: MultiplayerTokenState | null,
): void {
  useEffect(() => {
    if (!session.lobbyState || !tokenState) return;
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

function LobbyResolveError({
  error,
}: {
  readonly error: string;
}): React.ReactElement {
  return (
    <div className="text-text-theme-primary mx-auto max-w-2xl px-4 py-8">
      <BackToMultiplayerLink />
      <h1 className="mt-2 text-2xl font-bold">Lobby not found</h1>
      <p className="mt-2 text-sm text-rose-400">{error}</p>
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
    <div className="text-text-theme-primary mx-auto max-w-md px-4 py-8">
      <BackToMultiplayerLink />
      <h1 className="mt-2 text-2xl font-bold">Unlock vault</h1>
      <p className="text-text-theme-secondary mt-2 text-xs">
        Lobby{' '}
        <span className="text-text-theme-primary font-mono">{roomCode}</span>{' '}
        requires a signed identity. Enter your vault password to mint a token.
      </p>
      <input
        type="password"
        value={password}
        onChange={(e) => onPasswordChange(e.target.value)}
        className="border-border-theme bg-surface-deep text-text-theme-primary mt-3 w-full rounded border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
        placeholder="Vault password"
      />
      <button
        type="button"
        onClick={onSubmit}
        disabled={password.length === 0}
        className="disabled:bg-surface-raised mt-2 w-full rounded bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed"
      >
        Connect to lobby
      </button>
      {authError && (
        <p className="mt-2 text-xs text-rose-400" role="alert">
          {authError}
        </p>
      )}
    </div>
  );
}

function LobbyJoiningState({
  status,
  error,
}: {
  readonly status: string;
  readonly error?: ReturnType<typeof useMultiplayerSession>['error'];
}): React.ReactElement {
  return (
    <div className="text-text-theme-primary mx-auto max-w-2xl px-4 py-8">
      <BackToMultiplayerLink />
      <h1 className="mt-2 text-2xl font-bold">Joining lobby...</h1>
      <p className="text-text-theme-secondary mt-2 text-xs">
        Status: {status}. Waiting for the first lobby snapshot.
      </p>
      {error && (
        <p className="mt-2 text-xs text-rose-400" role="alert">
          {error.code ?? 'ERROR'}: {error.reason}
        </p>
      )}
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
      className="text-text-theme-primary mx-auto max-w-2xl px-4 py-8"
    >
      <BackToMultiplayerLink />
      <h1 className="mt-2 text-2xl font-bold">Multiplayer unavailable</h1>
      <p className="text-text-theme-secondary mt-2 text-sm" role="status">
        {onReconnect
          ? 'The connection was lost. Reconnect to load the latest match state.'
          : 'The server could not attach this lobby to the live multiplayer host. Return to the multiplayer hub and try the invite again.'}
      </p>
      {onReconnect && (
        <Button className="mt-4" onClick={onReconnect}>
          Reconnect
        </Button>
      )}
    </div>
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
  const router = useRouter();
  const roomCode =
    typeof router.query.roomCode === 'string' ? router.query.roomCode : null;

  const { resolution, resolveError } = useInviteResolution(roomCode);
  const [tokenState, setTokenState] = useState<MultiplayerTokenState | null>(
    null,
  );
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

  const { onPreviewRewind, onConfirmRewind } = useGmRewindProducers({
    matchId: resolution?.matchId ?? null,
    wireToken: tokenState?.wireToken ?? null,
    mirrorEvents: session.mirrorEvents,
  });
  // WHY here and not in the surface: the correction producers need the
  // match identity and the wire token, which only the page holds. Without
  // this the host GM's correction controls never mounted in production -
  // the surface renders them only when both handlers are passed, and the
  // sole caller that passed them was the /e2e proof page.
  const {
    onPreviewHostGmCorrection,
    setPrivateReason,
    onApproveHostGmCorrection,
    canApproveHostGmCorrection,
  } = useGmCorrectionProducers({
    matchId: resolution?.matchId ?? null,
    wireToken: tokenState?.wireToken ?? null,
    mirrorEvents: session.mirrorEvents,
  });
  const roster = useLobbyBattleRoster(
    session.mirrorSession,
    session.lobbyState?.seats,
    tokenState?.token.playerId,
  );

  if (!roomCode) {
    return (
      <div className="text-text-theme-primary mx-auto max-w-2xl px-4 py-8">
        <p>Loading...</p>
      </div>
    );
  }

  if (resolveError) {
    return <LobbyResolveError error={resolveError} />;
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

  if (!resolution || !session.lobbyState) {
    return <LobbyJoiningState status={session.status} error={session.error} />;
  }

  const sessionNotice = sessionErrorNotice(session);

  // Room navigation lives in the menu while the map fills the viewport. Pregame
  // keeps the narrow lobby column and the application navigation.
  if (session.lobbyState.status === 'active') {
    return (
      <LobbyMatchFrame notice={sessionNotice}>
        <NetworkedGameSurface
          roomHeader={<LobbyMatchHeader roomCode={roomCode} />}
          compactAvailability
          fitViewport
          mirrorSession={session.mirrorSession}
          mirrorEvents={session.mirrorEvents}
          seats={session.lobbyState.seats}
          playerId={tokenState.token.playerId}
          hostPlayerId={session.lobbyState.hostPlayerId}
          onMarkSeatAi={(slotId) =>
            session.sendIntent({ kind: 'MarkSeatAi', slotId })
          }
          status={session.status}
          pausedInfo={session.pausedInfo}
          closedInfo={session.closedInfo}
          intentError={session.intentError}
          onClearIntentError={session.clearIntentError}
          onSendGameIntent={session.sendGameIntent}
          onPreviewHostGmCorrection={onPreviewHostGmCorrection}
          onApproveHostGmCorrection={onApproveHostGmCorrection}
          canApproveHostGmCorrection={canApproveHostGmCorrection}
          onPrivateReasonChange={setPrivateReason}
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
      className="text-text-theme-primary mx-auto max-w-4xl px-4 py-8"
    >
      <header className="mb-6 flex items-center justify-between">
        <BackToMultiplayerLink />
        <span className="border-border-theme bg-surface-deep text-text-theme-secondary rounded border px-2 py-1 font-mono text-xs">
          {roomCode}
        </span>
      </header>
      {sessionNotice && <div className="mb-4">{sessionNotice}</div>}
      <LobbyPanel
        compactAvailability
        lobbyState={session.lobbyState}
        myPlayerId={tokenState.token.playerId}
        onIntent={session.sendIntent}
      />
    </div>
  );
}
