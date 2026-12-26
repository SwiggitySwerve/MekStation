/**
 * `/multiplayer`: join a match, or say what kind of battle to create and go
 * on to its units. With hidden information they are chosen in the lobby, so the
 * match is created here.
 *
 * The page signs the player of this device in by itself, which mints a
 * short-lived token through `/api/multiplayer/auth/token`. It stays in memory
 * until a lobby is opened, which keeps it for this tab.
 * Only an identity with a password asks for it here. With it typed, Create and
 * Join sign in by themselves.
 */
import Link from 'next/link';
import { useRouter } from 'next/router';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';

import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';

import { AwayGames } from '@/components/multiplayer/AwayGames';
import { CreateMatchForm } from '@/components/multiplayer/CreateMatchForm';
import { JoinMatchForm } from '@/components/multiplayer/JoinMatchForm';
import { MatchBrowser } from '@/components/multiplayer/MatchBrowser';
import { MatchHistory } from '@/components/multiplayer/MatchHistory';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AppIcon, Button, Card, Input, Notice } from '@/components/ui';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { DeviceName } from '@/components/vault/DeviceName';
import {
  updateMatchDraft,
  useMatchDraft,
} from '@/lib/multiplayer/client/matchDraft';
import { mintToken } from '@/lib/multiplayer/client/playerToken';
import { createMatch } from '@/pages-modules/multiplayer/createMatch';
import {
  clearMultiplayerTokenCredential,
  readMultiplayerMatchId,
  storeMultiplayerToken,
} from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import { useDeviceSignIn } from '@/pages-modules/multiplayer/useDeviceSignIn';
import { usePlayerSession } from '@/pages-modules/multiplayer/usePlayerSession';
import { PASSWORD_NEEDED } from '@/services/vault/passwordNeeded';
import {
  ensureNoPassword,
  useIdentitySelector,
} from '@/stores/useIdentityStore';
import { hidesInformation } from '@/utils/gameplay/hiddenInformation';
import { readJson, sendRequest } from '@/utils/loadJson';

// =============================================================================
// Types
// =============================================================================

type Step = 'auth' | 'create' | 'join';

const shortcuts = [
  { id: 'join-match', label: 'Room Code' },
  { id: 'join-at-home', label: 'Address and Code' },
  { id: 'create-match', label: 'Create Match' },
];
const sectionHeading =
  'text-text-theme-primary mb-3 scroll-mt-6 text-lg font-semibold';

// =============================================================================
// Page
// =============================================================================

export default function MultiplayerHubPage(): React.ReactElement {
  const router = useRouter();
  const [tokenState, setTokenState] = usePlayerSession();
  const [nameRevision, setNameRevision] = useState(0);
  const [editingName, setEditingName] = useState(false);
  const [hasResume, setHasResume] = useState(false);
  const hub = useRef<HTMLDivElement>(null);
  // The saved game moves above the local join form after a successful join.
  const showSavedGame = useCallback(() => {
    hub.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  const [hasReturn, setHasReturn] = useState(false);
  const [waitingForHost, setWaitingForHost] = useState(false);
  const [joiningFriend, setJoiningFriend] = useState(false);
  // A manual Join or Create may still be waiting when a rename signs us in again.
  const latest = useRef({ revision: 0, auth: tokenState });
  const remember = useCallback(
    (auth: MultiplayerTokenState) => {
      latest.current.auth = auth;
      setTokenState(auth);
    },
    [setTokenState],
  );
  function currentAuth(auth: MultiplayerTokenState): MultiplayerTokenState {
    if (latest.current.revision === nameRevision) return auth;
    if (!latest.current.auth)
      throw new Error('Your name changed. Try again when you are signed in.');
    return latest.current.auth;
  }
  const { asksPassword, problem } = useDeviceSignIn(
    tokenState === null,
    remember,
    nameRevision,
  );
  const lacksPassword = useIdentitySelector((state) => state.lacksPassword);
  const showSignIn = asksPassword === true && !lacksPassword && !tokenState;
  const draft = useMatchDraft();
  const [password, setPassword] = useState<string>('');
  const passwordField = useRef<HTMLInputElement>(null);
  /** The path of the lobby that is opening, if any. */
  const openingLobby = useRef<string | null>(null);
  // The latest choice wins even if an earlier POST is still in flight.
  const destination = useRef(0);
  const nextChoice = useCallback(() => ++destination.current, []);
  // Next can start a route asynchronously. Count a link at activation and
  // don't let its later routeChangeStart supersede a newer choice.
  const expectedStarts = useRef(new Set<string>());
  function followLink(path: string): void {
    nextChoice();
    expectedStarts.current.add(path);
  }

  async function pushChosenRoute(path: string): Promise<void> {
    expectedStarts.current.add(path);
    try {
      await router.push(path);
    } finally {
      expectedStarts.current.delete(path);
    }
  }

  useEffect(() => {
    // Browser history and links outside the hub have no hub click handler.
    function onStart(path: string): void {
      if (!expectedStarts.current.delete(path)) nextChoice();
    }
    router.events?.on('routeChangeStart', onStart);
    return () => {
      router.events?.off('routeChangeStart', onStart);
      nextChoice();
    };
  }, [nextChoice, router.events]);

  const [createdRoom, setCreatedRoom] = useState<{
    readonly code: string;
    readonly choice: number;
  } | null>(null);
  const [busy, setBusy] = useState<Partial<Record<Step, boolean>>>({});
  const [failure, setFailure] = useState<{
    readonly step: Step;
    readonly reason: string;
  } | null>(null);
  const errorOf = (step: Step): string | null =>
    failure?.step === step ? failure.reason : null;

  const waitingForSignIn =
    !tokenState && !asksPassword && !problem && !errorOf('auth');

  /**
   * Runs a step, signing in first when needed. A failure is shown at the step
   * it belongs to; a failed sign-in takes the player to the password.
   */
  async function withAuth(
    step: Step,
    fn?: (auth: MultiplayerTokenState, choice: number) => Promise<void>,
  ): Promise<void> {
    if (busy[step]) return;
    const choice = step === 'auth' ? destination.current : nextChoice();
    setFailure(null);
    setBusy((steps) => ({ ...steps, [step]: true }));
    let failing: Step = step;
    try {
      let auth = tokenState;
      if (!auth) {
        failing = 'auth';
        auth = await mintToken(
          password ||
            (await ensureNoPassword('Enter your vault password first.')),
        );
        if (choice !== destination.current) return;
        auth = currentAuth(auth);
        remember(auth);
        failing = step;
      }
      await fn?.(auth, choice);
    } catch (e) {
      if (choice !== destination.current) return;
      setFailure({
        step: failing,
        reason: e instanceof Error ? e.message : 'Unknown error',
      });
      if (failing === 'auth') passwordField.current?.focus();
    } finally {
      setBusy((steps) => ({ ...steps, [step]: false }));
    }
  }

  /**
   * Opens a lobby, with the sign-in kept for it first: Next.js loads the app
   * again when the files of the page take too long, which empties the memory.
   * The sign-in goes again when the player turns elsewhere meanwhile or the
   * page fails. A second press for the lobby that is opening changes nothing.
   */
  async function openLobby(
    roomCode: string,
    auth: MultiplayerTokenState,
  ): Promise<void> {
    const path = `/multiplayer/lobby/${encodeURIComponent(roomCode)}`;
    if (openingLobby.current === path) return;
    openingLobby.current = path;
    storeMultiplayerToken(roomCode, auth, readMultiplayerMatchId(roomCode));
    // `push` answers false for both; only this tells a player who turned
    // elsewhere from the app being loaded again at the lobby.
    // Another lobby may be the one that was given up, so the path counts too.
    const onError = (
      { cancelled }: { readonly cancelled?: boolean },
      failedPath: string,
    ): void => {
      if (cancelled && failedPath === path)
        clearMultiplayerTokenCredential(roomCode);
    };
    router.events.on('routeChangeError', onError);
    try {
      await pushChosenRoute(path);
    } catch (error) {
      clearMultiplayerTokenCredential(roomCode);
      throw error;
    } finally {
      router.events.off('routeChangeError', onError);
      if (openingLobby.current === path) openingLobby.current = null;
    }
  }

  // Reserve this choice on the click, before the home connection opens.
  async function enterListedLobby(
    roomCode: string,
    prepare?: () => Promise<unknown>,
  ): Promise<void> {
    if (!tokenState) return;
    const choice = nextChoice();
    try {
      if (prepare) await prepare();
      if (choice === destination.current)
        await openLobby(roomCode, currentAuth(tokenState));
    } catch (error) {
      if (choice === destination.current) throw error;
    }
  }

  // Creation and a rename's replacement sign-in can finish in either order.
  // Once the server has created a room, retry only sign-in or navigation.
  function enterCreatedLobby(roomCode: string): void {
    void withAuth('create', (auth) => openLobby(roomCode, auth));
  }
  const enterWhenReady = useEffectEvent(() => {
    if (createdRoom?.choice === destination.current) {
      enterCreatedLobby(createdRoom.code);
    }
  });
  useEffect(() => {
    if (createdRoom && tokenState && !busy.create) enterWhenReady();
  }, [createdRoom, tokenState, busy.create]);

  function handleCreate(): void {
    if (createdRoom) return;
    void withAuth('create', async (auth, choice) => {
      if (!hidesInformation(draft)) {
        await pushChosenRoute('/multiplayer/create');
        return;
      }
      const result = await createMatch(draft, auth);
      if ('refused' in result)
        throw new Error('The server refused this match.');
      setCreatedRoom({ code: result.roomCode, choice });
    });
  }

  /**
   * Submit handler for Join. Resolves the code to a matchId via the
   * invite endpoint and routes to the lobby. Resolution failures
   * surface inline so the user can retype.
   */
  async function handleJoin(roomCode: string): Promise<void> {
    await withAuth('join', async (auth, choice) => {
      const failed = 'The match could not be joined';
      const res = await sendRequest(
        failed,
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
      // Invite endpoint returns matchId+status — we use the room code
      // the user typed as the lobby URL key (it's the human-friendly
      // identifier; the lobby page resolves it again via the same
      // endpoint to fetch matchId).
      await readJson(failed, res);
      if (choice === destination.current)
        void openLobby(roomCode, currentAuth(auth));
    });
  }

  const secondary = showSignIn || editingName || !!createdRoom;
  // Keep the keyed panels mounted when a refresh moves a saved game first.
  const browser = (
    <Card
      key="browser"
      as="section"
      className={hasResume ? 'md:col-span-2' : ''}
    >
      <MatchBrowser
        wireToken={tokenState?.wireToken ?? null}
        onJoinLobby={enterListedLobby}
        onFollowLink={followLink}
        onHasResume={setHasResume}
        secondary={secondary}
      />
    </Card>
  );
  const localJoin = (
    <section key="local">
      <h2 id="join-match" tabIndex={-1} className={sectionHeading}>
        Join on This Computer
      </h2>
      <JoinMatchForm
        onSubmit={handleJoin}
        busy={busy.join}
        error={errorOf('join')}
        secondary={secondary || hasResume || hasReturn || joiningFriend}
      />
    </section>
  );
  const friendJoin = (
    <section key="friend">
      <h2 id="join-at-home" tabIndex={-1} className={sectionHeading}>
        Join a Friend at Home
      </h2>
      <AwayGames
        onHasReturn={setHasReturn}
        onJoiningChange={setJoiningFriend}
        onWaitingChange={setWaitingForHost}
        onJoined={showSavedGame}
        secondary={secondary || hasResume}
      />
    </section>
  );

  return (
    <div ref={hub} className="mx-auto max-w-4xl px-4 pt-4 pb-8 md:pt-8">
      <header className="mb-4">
        <Link
          href="/"
          onNavigate={() => followLink('/')}
          className="text-text-theme-secondary hover:text-accent mb-2 inline-flex min-h-8 items-center gap-2 text-sm transition-colors pointer-coarse:min-h-11"
        >
          <AppIcon name="arrow-left" size="inline" aria-hidden="true" />
          Back to Dashboard
        </Link>
        <h1 className="text-text-theme-primary text-3xl font-bold">
          Multiplayer
        </h1>
        <ModeAvailabilityNotice mode="hosted" />
      </header>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 md:mb-5">
        {asksPassword === false && (
          <DeviceName
            localProfile={hasReturn || joiningFriend}
            onEditingChange={setEditingName}
            onRenamed={() => {
              latest.current = { revision: nameRevision + 1, auth: null };
              setTokenState(null);
              setNameRevision(latest.current.revision);
            }}
          />
        )}
        <nav
          aria-label="Multiplayer"
          className="flex w-full flex-wrap items-center justify-between gap-x-4 md:w-auto md:gap-x-6"
        >
          {shortcuts.map(({ id, label }) => (
            <a
              key={id}
              href={`#${id}`}
              className={`${CONTROL_HEIGHT} text-text-theme-primary decoration-border-theme-strong hover:text-accent inline-flex items-center text-sm font-medium underline underline-offset-4`}
            >
              {createdRoom && id === 'create-match' ? 'Your Lobby' : label}
            </a>
          ))}
        </nav>
      </div>
      {!asksPassword && !tokenState && (
        <Notice className="mb-6">{errorOf('auth') ?? problem}</Notice>
      )}

      {lacksPassword && (
        <Notice
          tone="warning"
          className="mb-6"
          action={
            <Link
              href="/settings#vault"
              onNavigate={() => followLink('/settings#vault')}
              className="hover:text-accent underline"
            >
              Open Settings
            </Link>
          }
        >
          {PASSWORD_NEEDED}
        </Notice>
      )}
      {showSignIn && (
        <Card as="section" className="mb-6">
          <h2 className="text-text-theme-primary mb-3 text-lg font-semibold">
            Sign In
          </h2>
          <p
            id="password-reason"
            className="text-text-theme-secondary mb-3 text-sm"
          >
            Your vault password shows the other players that it is you. Once it
            is typed, joining or creating a match also signs you in. You can
            take it off in{' '}
            <Link
              href="/settings#vault"
              onNavigate={() => followLink('/settings#vault')}
              className="hover:text-accent underline"
            >
              Settings
            </Link>
            .
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void withAuth('auth');
            }}
            className="flex flex-col gap-3 md:flex-row"
          >
            <Input
              ref={passwordField}
              type="password"
              autoComplete="current-password"
              label="Vault Password"
              aria-describedby="password-reason"
              variant="compact"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={errorOf('auth') ?? undefined}
            />
            {/* Beside the field, below the height of its label. */}
            <Button
              type="submit"
              aria-describedby="password-reason"
              variant="primary"
              className="shrink-0 md:mt-6 md:self-start md:pointer-fine:min-h-9"
              disabled={busy.auth || !password}
            >
              {busy.auth ? 'Signing In…' : 'Sign In'}
            </Button>
          </form>
        </Card>
      )}

      <div className="grid items-start gap-6 md:grid-cols-2">
        {hasResume && browser}
        <Card className="divide-border-theme-subtle divide-y [&>section:first-child]:pb-5 [&>section:last-child]:pt-5">
          {hasReturn || waitingForHost
            ? [friendJoin, localJoin]
            : [localJoin, friendJoin]}
        </Card>
        <Card
          as="section"
          className={
            hasResume
              ? 'md:col-start-2 md:row-span-2 md:row-start-2'
              : 'md:col-start-2 md:row-span-3 md:row-start-1'
          }
        >
          <h2 id="create-match" tabIndex={-1} className={sectionHeading}>
            {createdRoom ? 'Your Lobby' : 'Create Match'}
          </h2>
          {createdRoom ? (
            <div className="space-y-4">
              <p
                id="created-room"
                className="text-text-theme-secondary text-sm"
              >
                Your match is ready. Room code{' '}
                <strong>{createdRoom.code}</strong>.
              </p>
              <Notice>{errorOf('create')}</Notice>
              <Button
                variant={showSignIn || editingName ? 'secondary' : 'primary'}
                fullWidth
                aria-describedby="created-room"
                disabled={waitingForSignIn || busy.create}
                onClick={() => enterCreatedLobby(createdRoom.code)}
              >
                {waitingForSignIn
                  ? 'Signing In…'
                  : busy.create
                    ? 'Opening…'
                    : 'Open Lobby'}
              </Button>
            </div>
          ) : (
            <>
              <p className="text-text-theme-secondary mb-4 text-sm">
                Set the rules, then invite players to your lobby.
              </p>
              <CreateMatchForm
                draft={draft}
                onChange={updateMatchDraft}
                onSubmit={handleCreate}
                busy={busy.create}
                error={errorOf('create')}
                defaultName={tokenState?.displayName}
                secondary
              />
            </>
          )}
        </Card>
        {!hasResume && browser}
        {tokenState && (
          <Card as="section">
            <MatchHistory wireToken={tokenState.wireToken} />
          </Card>
        )}
      </div>
    </div>
  );
}
