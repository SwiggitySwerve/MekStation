/**
 * `/multiplayer`: join a match or create one; both open its lobby.
 *
 * A player signs in with the vault password, which mints a short-lived token
 * through `/api/multiplayer/auth/token`. It stays in this page's state only.
 * With the password typed, Create and Join sign in by themselves.
 */
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useRef, useState } from 'react';

import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';
import type {
  IMatchConfig,
  IMatchUnitBootstrapEntry,
} from '@/lib/multiplayer/server/IMatchStore';

import { CreateMatchForm } from '@/components/multiplayer/CreateMatchForm';
import { JoinMatchForm } from '@/components/multiplayer/JoinMatchForm';
import { MatchBrowser } from '@/components/multiplayer/MatchBrowser';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AppIcon, Button, Card, Input } from '@/components/ui';
import { mintToken } from '@/lib/multiplayer/client/playerToken';

// =============================================================================
// Types
// =============================================================================

type Step = 'auth' | 'create' | 'join';

interface ICreateMatchResponse {
  readonly matchId: string;
  readonly roomCode?: string;
  readonly meta: { readonly roomCode?: string; readonly matchId: string };
}

interface IInviteResponse {
  readonly matchId: string;
  readonly status: string;
  readonly layout?: string;
}

// =============================================================================
// Page
// =============================================================================

export default function MultiplayerHubPage(): React.ReactElement {
  const router = useRouter();
  const [tokenState, setTokenState] = useState<MultiplayerTokenState | null>(
    null,
  );
  const [password, setPassword] = useState<string>('');
  const passwordField = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Step | null>(null);
  const [failure, setFailure] = useState<{
    readonly step: Step;
    readonly reason: string;
  } | null>(null);
  const errorOf = (step: Step): string | null =>
    failure?.step === step ? failure.reason : null;

  /**
   * Runs a step, signing in first when needed. A failure is shown at the step
   * it belongs to; a failed sign-in takes the player to the password.
   */
  async function withAuth(
    step: Step,
    fn?: (auth: MultiplayerTokenState) => Promise<void>,
  ): Promise<void> {
    setFailure(null);
    setBusy(step);
    let failing: Step = step;
    try {
      let auth = tokenState;
      if (!auth) {
        failing = 'auth';
        if (!password) throw new Error('Enter your vault password first.');
        auth = await mintToken(password);
        setTokenState(auth);
        failing = step;
      }
      await fn?.(auth);
    } catch (e) {
      setFailure({
        step: failing,
        reason: e instanceof Error ? e.message : 'Unknown error',
      });
      if (failing === 'auth') passwordField.current?.focus();
    } finally {
      setBusy(null);
    }
  }

  /**
   * Submit handler for Create. Posts to /api/multiplayer/matches with
   * the form's layout + map config + chosen displayName, then routes
   * to the lobby keyed by roomCode (so refresh keeps you on the right
   * lobby).
   */
  async function handleCreate(value: {
    layout: import('@/types/multiplayer/Lobby').TeamLayout;
    displayName: string;
    mapRadius: number;
    turnLimit: number;
    fogOfWar: boolean;
    optionalRules?: readonly string[];
    unitBootstrap: readonly IMatchUnitBootstrapEntry[];
  }): Promise<void> {
    await withAuth('create', async (auth) => {
      const config: IMatchConfig = {
        mapRadius: value.mapRadius,
        turnLimit: value.turnLimit,
        fogOfWar: value.fogOfWar,
        ...(value.optionalRules ? { optionalRules: value.optionalRules } : {}),
      };
      const res = await fetch('/api/multiplayer/matches', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.wireToken}`,
        },
        body: JSON.stringify({
          config,
          layout: value.layout,
          displayName: value.displayName,
          unitBootstrap: value.unitBootstrap,
        }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as ICreateMatchResponse;
      const code = data.roomCode ?? data.meta.roomCode;
      if (!code) {
        throw new Error("Server didn't return a room code");
      }
      void router.push(`/multiplayer/lobby/${encodeURIComponent(code)}`);
    });
  }

  /**
   * Submit handler for Join. Resolves the code to a matchId via the
   * invite endpoint and routes to the lobby. Resolution failures
   * surface inline so the user can retype.
   */
  async function handleJoin(roomCode: string): Promise<void> {
    await withAuth('join', async (auth) => {
      const res = await fetch(
        `/api/multiplayer/invites/${encodeURIComponent(roomCode)}`,
        {
          headers: {
            Authorization: `Bearer ${auth.wireToken}`,
          },
        },
      );
      if (res.status === 404) {
        throw new Error(`No active match with room code ${roomCode}`);
      }
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      // Invite endpoint returns matchId+status — we use the room code
      // the user typed as the lobby URL key (it's the human-friendly
      // identifier; the lobby page resolves it again via the same
      // endpoint to fetch matchId).
      const _data = (await res.json()) as IInviteResponse;
      void _data;
      void router.push(`/multiplayer/lobby/${encodeURIComponent(roomCode)}`);
    });
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <header className="mb-6">
        <Link
          href="/"
          className="text-text-theme-secondary hover:text-accent mb-4 inline-flex min-h-8 items-center gap-2 text-sm transition-colors pointer-coarse:min-h-11"
        >
          <AppIcon name="arrow-left" size="inline" aria-hidden="true" />
          Back to Dashboard
        </Link>
        <h1 className="text-text-theme-primary text-3xl font-bold">
          Multiplayer
        </h1>
        <ModeAvailabilityNotice mode="hosted" />
      </header>

      {!tokenState && (
        <Card as="section" className="mb-6">
          <h2 className="text-text-theme-primary mb-3 text-lg font-semibold">
            Sign In
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void withAuth('auth');
            }}
            className="flex flex-col gap-3 md:max-w-md"
          >
            <Input
              ref={passwordField}
              type="password"
              autoComplete="current-password"
              label="Vault Password"
              description="It shows the other players that it is you."
              variant="compact"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={errorOf('auth') ?? undefined}
            />
            <Button
              type="submit"
              variant="primary"
              fullWidth
              disabled={busy === 'auth'}
            >
              {busy === 'auth' ? 'Signing In…' : 'Sign In'}
            </Button>
          </form>
          <Link
            href="/settings#vault"
            className="text-text-theme-secondary hover:text-accent mt-2 inline-flex min-h-8 items-center text-sm underline pointer-coarse:min-h-11"
          >
            First time here? Set up your identity in Settings.
          </Link>
        </Card>
      )}

      <div className="grid items-start gap-6 md:grid-cols-2">
        <Card as="section">
          <h2 className="text-text-theme-primary mb-4 text-lg font-semibold">
            Join Match
          </h2>
          <JoinMatchForm
            onSubmit={handleJoin}
            busy={busy === 'join'}
            error={errorOf('join')}
          />
          <div className="mt-6">
            <MatchBrowser
              wireToken={tokenState?.wireToken ?? null}
              onJoinLobby={(roomCode) => {
                void router.push(
                  `/multiplayer/lobby/${encodeURIComponent(roomCode)}`,
                );
              }}
            />
          </div>
        </Card>
        <Card as="section">
          <h2 className="text-text-theme-primary mb-4 text-lg font-semibold">
            Create Match
          </h2>
          <CreateMatchForm
            onSubmit={handleCreate}
            busy={busy === 'create'}
            error={errorOf('create')}
            defaultName={tokenState?.displayName}
            secondary={!tokenState}
          />
        </Card>
      </div>
    </div>
  );
}
