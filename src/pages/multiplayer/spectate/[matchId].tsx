import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';

import { IdentitySetupLink } from '@/components/multiplayer/IdentitySetupLink';
import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import { ReplayReloadRequired } from '@/components/multiplayer/ReplayReloadRequired';
import { Button, Input, LoadingState, Notice } from '@/components/ui';
import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';
import { useSpectatorRegistration } from '@/hooks/useSpectatorRegistration';
import { SIGN_IN_EXPIRED } from '@/lib/multiplayer/client';
import { buildWsUrl, mintToken } from '@/lib/multiplayer/client/playerToken';
import { recallRunningMatch } from '@/lib/multiplayer/client/runningMatches';
import {
  LobbyMatchFrame,
  LobbyMatchHeader,
  MatchPageHeader,
  sessionErrorNotice,
  SIGN_IN_EXPIRED_TEXT,
} from '@/pages-modules/multiplayer/LobbyMatchFrame';
import { usePlayerSession } from '@/pages-modules/multiplayer/usePlayerSession';

function SpectatorAuthPrompt({
  matchId,
  password,
  authError,
  onPasswordChange,
  onSubmit,
}: {
  readonly matchId: string;
  readonly password: string;
  readonly authError: string | null;
  readonly onPasswordChange: (password: string) => void;
  readonly onSubmit: () => void;
}): React.ReactElement {
  const match = useMemo(() => recallRunningMatch(matchId), [matchId]);
  return (
    <div className="text-text-theme-primary mx-auto max-w-md px-4 pt-4 pb-8 md:pt-8">
      <MatchPageHeader title="Watch Match">
        {match && (
          <p
            data-testid="watched-match"
            className="w-full [overflow-wrap:anywhere]"
          >
            {match.players}
            <span className="text-text-theme-secondary block text-sm">
              {match.created}
            </span>
          </p>
        )}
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
          Enter your vault password to watch. It shows the players that it is
          you.
        </p>
        <Button
          type="submit"
          aria-describedby="password-reason"
          variant="primary"
          fullWidth
          className="mt-4"
          disabled={!password}
        >
          Watch Match
        </Button>
        <Notice className="mt-2">{authError}</Notice>
        <IdentitySetupLink className="mt-2" />
      </form>
    </div>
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
  const [password, setPassword] = useState<string>('');
  const [authError, setAuthError] = useState<string | null>(null);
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
  const signInExpired = session.closedInfo?.code === SIGN_IN_EXPIRED;
  useEffect(() => {
    if (!signInExpired) return;
    setTokenState(null);
    setAuthError(SIGN_IN_EXPIRED_TEXT);
  }, [signInExpired, setTokenState]);
  useEffect(() => {
    if (session.status === 'ready') markBound();
  }, [session.status, markBound]);

  if (!matchId) {
    return <LoadingState />;
  }

  if (!tokenState) {
    return (
      <SpectatorAuthPrompt
        matchId={matchId}
        password={password}
        authError={authError}
        onPasswordChange={setPassword}
        onSubmit={() => {
          setAuthError(null);
          void (async () => {
            try {
              const t = await mintToken(password);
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

  if (registerError) {
    return <SpectatorRegisterError error={registerError} />;
  }

  if (session.status === 'reload-required') return <ReplayReloadRequired />;

  return (
    <LobbyMatchFrame notice={sessionErrorNotice(session)}>
      <NetworkedGameSurface
        roomHeader={<LobbyMatchHeader />}
        fitViewport
        compactAvailability
        mirrorSession={session.mirrorSession}
        mirrorEvents={session.mirrorEvents}
        seats={session.lobbyState?.seats ?? []}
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
