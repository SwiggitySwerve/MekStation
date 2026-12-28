/**
 * Shared full-window frame for seated players and spectators.
 *
 * Mounting the frame claims the immersive battle viewport, so application
 * navigation hides only while a match is live; pregame lobby states never
 * render it and keep their navigation. Controls respect safe area insets
 * while the board itself extends all the way to the screen edges.
 */
import Link from 'next/link';
import { useId, useState } from 'react';

import type { IUseMultiplayerSessionResult } from '@/hooks/useMultiplayerSession';

import { useBattleViewport } from '@/components/common/BattleViewport';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { Button, Input, Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { SIGN_IN_EXPIRED, SIGN_IN_REFUSED } from '@/lib/multiplayer/client';
import { useIdentitySelector } from '@/stores/useIdentityStore';

/** The head of every page around a hosted match, before the battle opens. */
export function MatchPageHeader({
  title,
  menu,
  recovery,
  children,
}: {
  readonly title: string;
  /** Rare actions on the whole page, in the top right corner. */
  readonly menu?: React.ReactNode;
  /** Put the next step before the general preview warning. */
  readonly recovery?: React.ReactNode;
  /** At the right edge, below the title on a narrow screen. */
  readonly children?: React.ReactNode;
}): React.ReactElement {
  return (
    <header className="mb-4 md:mb-6">
      <div className="mb-4 flex min-h-9 items-center justify-between gap-2 pointer-coarse:min-h-11">
        <Link
          href="/multiplayer"
          className="text-text-theme-secondary hover:text-accent inline-flex min-h-8 items-center gap-2 text-sm transition-colors pointer-coarse:min-h-11"
        >
          <AppIcon name="arrow-left" size="inline" aria-hidden="true" />
          Back to Multiplayer
        </Link>
        {menu}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className={recovery ? 'text-balance' : undefined}>
          <h1 className="text-text-theme-primary text-page text-balance">
            {title}
          </h1>
          {recovery}
          <ModeAvailabilityNotice mode="hosted" sentenceOnly={!!recovery} />
        </div>
        {children}
      </div>
    </header>
  );
}

/**
 * Asks for the sign-in a match needs: with a password field when the identity
 * has a password, else, after the server refused, with the button alone.
 */
export function MatchSignIn({
  title,
  children,
  asksPassword,
  reason,
  action,
  retryIdentity,
  problem,
  onSignIn,
}: {
  readonly title: string;
  /** What the header says about the match. */
  readonly children?: React.ReactNode;
  readonly asksPassword: boolean;
  /** Why a password is asked for. */
  readonly reason: string;
  readonly action: string;
  /** The lobby could not check whether this player has a password. */
  readonly retryIdentity?: boolean;
  readonly problem: string | null;
  /** Its failure is shown here. */
  readonly onSignIn: (password: string) => Promise<void>;
}): React.ReactElement {
  const lacksPassword = useIdentitySelector((state) => state.lacksPassword);
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const reasonId = useId();
  const showPassword = asksPassword && !lacksPassword;
  const issue = failure ?? problem;
  const describedBy =
    showPassword || (retryIdentity && issue) ? reasonId : undefined;
  return (
    <div className="text-text-theme-primary page-edges py-6 *:max-w-md">
      <MatchPageHeader title={title}>{children}</MatchPageHeader>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setFailure('');
          onSignIn(showPassword ? password : '').catch((error: Error) =>
            setFailure(error.message),
          );
        }}
      >
        {showPassword && (
          <>
            <Input
              type="password"
              required
              autoComplete="current-password"
              label="Vault Password"
              aria-describedby={describedBy}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p id={reasonId} className="text-text-theme-secondary mt-2 text-sm">
              {reason}
            </p>
          </>
        )}
        {retryIdentity && issue && (
          <Notice>
            <span id={reasonId}>
              {issue.replace(/, then try again\.$/, '.')}
            </span>
          </Notice>
        )}
        <Button
          type="submit"
          aria-describedby={describedBy}
          variant="primary"
          fullWidth
          className="mt-4"
          disabled={showPassword && !password}
        >
          {retryIdentity ? 'Try Again' : action}
        </Button>
        {!retryIdentity && <Notice className="mt-2">{issue}</Notice>}
      </form>
    </div>
  );
}

/**
 * Above the sign-in when a match closed because of it; undefined when it
 * closed for another reason or is open.
 */
export function signInEndedText(code: string | undefined): string | undefined {
  if (code === SIGN_IN_EXPIRED)
    return 'Your sign-in has expired. Sign in again to return.';
  if (code === SIGN_IN_REFUSED)
    return 'The server did not accept your sign-in. Sign in again to return.';
  return undefined;
}

export function sessionErrorNotice(
  session: Pick<
    IUseMultiplayerSessionResult,
    'error' | 'status' | 'mirrorSession'
  >,
): React.ReactElement | null {
  // The board says itself that it is paused, and for whom.
  const shownOnBoard = session.status === 'paused' && session.mirrorSession;
  return session.error && session.status !== 'ready' && !shownOnBoard ? (
    <Notice className="mb-1 shrink-0">
      {session.error.code}: {session.error.reason}
    </Notice>
  ) : null;
}

export { LobbyMatchHeader } from './LobbyMatchHeader';

export function LobbyMatchFrame({
  notice,
  children,
}: {
  /** A session failure stays visible above the board. */
  readonly notice?: React.ReactNode;
  readonly children: React.ReactNode;
}): React.ReactElement {
  useBattleViewport();
  return (
    <div
      data-testid="multiplayer-lobby-page"
      data-layout="match"
      className="text-text-theme-primary flex h-dvh min-h-0 w-full flex-col overflow-hidden"
    >
      {notice}
      <div
        data-testid="lobby-match-surface"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        {children}
      </div>
    </div>
  );
}
