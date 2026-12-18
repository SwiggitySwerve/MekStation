/**
 * Shared full-window frame for seated players and spectators.
 *
 * Mounting the frame claims the immersive battle viewport, so application
 * navigation hides only while a match is live; pregame lobby states never
 * render it and keep their navigation. Controls respect safe area insets
 * while the board itself extends all the way to the screen edges.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import Link from 'next/link';
import { useId } from 'react';

import type { IUseMultiplayerSessionResult } from '@/hooks/useMultiplayerSession';

import { useBattleViewport } from '@/components/common/BattleViewport';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

export function BackToMultiplayerLink(): React.ReactElement {
  return (
    <div>
      <Link
        href="/multiplayer"
        className="text-text-theme-secondary hover:text-text-theme-primary text-sm"
      >
        Back to multiplayer hub
      </Link>
      <ModeAvailabilityNotice mode="hosted" />
    </div>
  );
}

export function sessionErrorNotice(
  session: Pick<IUseMultiplayerSessionResult, 'error' | 'status'>,
): React.ReactElement | null {
  return session.error && session.status !== 'ready' ? (
    <div
      role="alert"
      className="mb-1 shrink-0 rounded border border-rose-700 bg-rose-900/20 p-3 text-sm text-rose-200"
    >
      {session.error.code}: {session.error.reason}
    </div>
  ) : null;
}

/**
 * Room identity and navigation in the Battle menu, or immediately above
 * the loading and closed surfaces. The preview
 * warning stays one tap away in a disclosure and is the summary's accessible
 * description, so screen readers hear it without opening it.
 */
export function LobbyMatchHeader(
  identity: { readonly roomCode: string } | { readonly spectator: true },
): React.ReactElement {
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
        Back to multiplayer hub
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
      {'roomCode' in identity ? (
        <span
          aria-label={`Room code ${identity.roomCode}`}
          className="border-border-theme bg-surface-deep text-text-theme-secondary ml-auto shrink-0 rounded border px-2 py-1 font-mono"
        >
          {identity.roomCode}
        </span>
      ) : (
        <span className="ml-auto shrink-0 rounded border border-sky-700 bg-sky-900/30 px-2 py-1 text-sky-300">
          Spectator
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
