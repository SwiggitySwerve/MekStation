import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import { ReplayReloadRequired } from '@/components/multiplayer/ReplayReloadRequired';
import { LoadingState, Notice } from '@/components/ui';
import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';
import { useSpectatorRegistration } from '@/hooks/useSpectatorRegistration';
import { SIGN_IN_REFUSED } from '@/lib/multiplayer/client';
import {
  buildWsUrl,
  mintToken,
  type MultiplayerTokenState,
} from '@/lib/multiplayer/client/playerToken';
import { recallRunningMatch } from '@/lib/multiplayer/client/runningMatches';
import {
  LobbyMatchFrame,
  LobbyMatchHeader,
  MatchPageHeader,
  MatchSignIn,
  sessionErrorNotice,
  signInEndedText,
} from '@/pages-modules/multiplayer/LobbyMatchFrame';
import { useDeviceSignIn } from '@/pages-modules/multiplayer/useDeviceSignIn';
import { usePlayerSession } from '@/pages-modules/multiplayer/usePlayerSession';
import { ensureNoPassword } from '@/stores/useIdentityStore';
import { GameStatus } from '@/types/gameplay/GameSessionInterfaces';

/** Which match it is, as far as this browser saw it in a list. */
function WatchedMatch({
  matchId,
}: {
  readonly matchId: string;
}): React.ReactElement | null {
  const match = useMemo(() => recallRunningMatch(matchId), [matchId]);
  return (
    match && (
      <p
        data-testid="watched-match"
        className="w-full [overflow-wrap:anywhere]"
      >
        {match.players}
        <span className="text-text-theme-secondary block text-sm">
          {match.created}
        </span>
      </p>
    )
  );
}

function SpectatorRegisterError({
  error,
}: {
  readonly error: string;
}): React.ReactElement {
  return (
    <div className="text-text-theme-primary mx-auto max-w-2xl px-4 pt-4 pb-8 md:pt-8">
      <MatchPageHeader title="Cannot Watch This Match" />
      <Notice>{error}</Notice>
    </div>
  );
}

export default function SpectatePage(): React.ReactElement {
  const router = useRouter();
  const matchId =
    typeof router.query.matchId === 'string' ? router.query.matchId : null;

  const [tokenState, setTokenState] = usePlayerSession();
  const [authError, setAuthError] = useState<string | null>(null);
  // A server that refused a sign-in would refuse the next one too.
  const [refused, setRefused] = useState(false);
  const signIn = useCallback(
    (auth: MultiplayerTokenState) => {
      setAuthError(null);
      setTokenState(auth);
    },
    [setTokenState],
  );
  const { asksPassword, problem } = useDeviceSignIn(
    !tokenState && !refused && matchId !== null,
    signIn,
  );
  const { registered, registerError, reRegister, markBound } =
    useSpectatorRegistration(matchId, tokenState);

  const wsUrl = registered && matchId ? buildWsUrl(matchId) : null;
  const auth = useMemo(
    () =>
      tokenState
        ? { playerId: tokenState.token.playerId, token: tokenState.token }
        : null,
    [tokenState],
  );
  const session = useMultiplayerSession(
    wsUrl,
    registered ? matchId : null,
    auth,
  );

  // The server releases a spectator seat when the viewer's sockets are gone and
  // at boot after a restart, so the reconnect is refused with AUTH_REJECTED and
  // the client closes for good. Register again (bounded to one per successful
  // bind) and the session hook rebinds; a refusal of that is a registerError.
  const admissionRefused =
    registered && session.closedInfo?.code === 'AUTH_REJECTED';
  useEffect(() => {
    if (admissionRefused) reRegister();
  }, [admissionRefused, reRegister]);
  const closedCode = session.closedInfo?.code;
  useEffect(() => {
    const signInEnded = signInEndedText(closedCode);
    if (!signInEnded) return;
    setTokenState(null);
    setAuthError(signInEnded);
    setRefused(closedCode === SIGN_IN_REFUSED);
  }, [closedCode, setTokenState]);
  useEffect(() => {
    if (session.status === 'ready') markBound();
  }, [session.status, markBound]);

  if (!matchId) {
    return <LoadingState />;
  }

  if (!tokenState) {
    if (!asksPassword && !refused && !problem)
      return <LoadingState message="Signing in..." />;
    return (
      <MatchSignIn
        title="Watch Match"
        asksPassword={asksPassword === true}
        reason="Enter your vault password to watch. It shows the players that it is you."
        action="Watch Match"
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
        <WatchedMatch matchId={matchId} />
      </MatchSignIn>
    );
  }

  if (registerError) {
    return <SpectatorRegisterError error={registerError} />;
  }

  if (session.status === 'reload-required') return <ReplayReloadRequired />;

  return (
    <LobbyMatchFrame notice={sessionErrorNotice(session)}>
      <NetworkedGameSurface
        roomHeader={
          <LobbyMatchHeader
            finished={
              session.mirrorSession?.currentState.status ===
              GameStatus.Completed
            }
          />
        }
        fitViewport
        compactAvailability
        mirrorSession={session.mirrorSession}
        mirrorEvents={session.mirrorEvents}
        seats={session.lobbyState?.seats ?? []}
        away={session.lobbyState?.away}
        disconnectedSlots={session.lobbyState?.disconnectedSlots}
        playerId={tokenState.token.playerId}
        hostPlayerId={session.lobbyState?.hostPlayerId}
        status={session.status}
        pausedInfo={session.pausedInfo}
        closedInfo={session.closedInfo}
        onReconnect={session.reconnectNow}
        intentError={session.intentError}
        wentBackTo={session.wentBackTo}
        onClearIntentError={session.clearIntentError}
        onSendGameIntent={session.sendGameIntent}
        clientLifecycle={session.clientLifecycle}
        projectionSignal={session.projectionSignal}
        spectator
      />
    </LobbyMatchFrame>
  );
}
