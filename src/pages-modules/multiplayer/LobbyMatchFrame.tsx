/**
 * Shared full-window frame for seated players and spectators.
 *
 * Mounting the frame claims the immersive battle viewport, so application
 * navigation hides only while a match is live; pregame lobby states never
 * render it and keep their navigation. Controls respect safe area insets
 * while the board itself extends all the way to the screen edges.
 */
import Link from 'next/link';
import { useId } from 'react';

import type { IUseMultiplayerSessionResult } from '@/hooks/useMultiplayerSession';

import { useBattleViewport } from '@/components/common/BattleViewport';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { SIGN_IN_EXPIRED, SIGN_IN_REFUSED } from '@/lib/multiplayer/client';
import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

/** The head of every page around a hosted match, before the battle opens. */
export function MatchPageHeader({
  title,
  menu,
  children,
}: {
  readonly title: string;
  /** Rare actions on the whole page, in the top right corner. */
  readonly menu?: React.ReactNode;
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
        <div>
          <h1 className="text-text-theme-primary text-3xl font-bold">
            {title}
          </h1>
          <ModeAvailabilityNotice mode="hosted" />
        </div>
        {children}
      </div>
    </header>
  );
}

/**
 * Above the password form when a match closed because of the sign-in;
 * undefined when it closed for another reason or is open.
 */
export function signInEndedText(code: string | undefined): string | undefined {
  if (code === SIGN_IN_EXPIRED)
    return 'Your sign-in has expired. Enter your vault password to return.';
  if (code === SIGN_IN_REFUSED)
    return 'The server did not accept your sign-in. Enter your vault password to return.';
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

/**
 * Room identity and navigation in the Battle menu, or immediately above
 * the loading and closed surfaces. The preview
 * warning stays one tap away in a disclosure and is the summary's accessible
 * description, so screen readers hear it without opening it.
 */
export function LobbyMatchHeader({
  roomCode,
}: {
  /** Absent for a watcher, who has no room to share. */
  readonly roomCode?: string;
}): React.ReactElement {
  const warningId = useId();
  const notice = getModeNotice('hosted');
  return (
    <header
      data-testid="lobby-match-header"
      className="mb-1 flex h-11 shrink-0 flex-nowrap items-center gap-2 text-xs"
    >
      <Link
        href="/multiplayer"
        className="text-text-theme-secondary hover:text-text-theme-primary inline-flex h-11 min-w-0 items-center truncate"
      >
        Back to Multiplayer
      </Link>
      {notice && (
        <details className="relative shrink-0">
          <summary
            aria-describedby={warningId}
            className="text-text-theme-primary inline-flex h-11 cursor-pointer list-none items-center px-1 font-semibold [&::-webkit-details-marker]:hidden"
          >
            <span className="border-border-theme rounded border px-1.5 py-0.5">
              {notice.label}
            </span>
          </summary>
          <p
            id={warningId}
            className="border-border-theme bg-surface-deep text-text-theme-secondary absolute top-full left-0 z-20 w-56 rounded border p-2 shadow-lg"
          >
            {notice.sentence}
          </p>
        </details>
      )}
      {roomCode && (
        <span
          aria-label={`Room code ${roomCode}`}
          className="border-border-theme bg-surface-deep text-text-theme-secondary ml-auto shrink-0 rounded border px-2 py-1 font-mono"
        >
          {roomCode}
        </span>
      )}
    </header>
  );
}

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
