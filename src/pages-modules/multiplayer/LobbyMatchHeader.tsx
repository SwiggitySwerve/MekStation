import Link from 'next/link';
import { useId } from 'react';

import { BattleCopy } from '@/components/multiplayer/BattleCopy';
import { GUEST_EXIT } from '@/components/multiplayer/MatchResult';
import { AppIcon } from '@/components/ui/AppIcon';
import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

/**
 * Room identity and navigation in the Battle menu, or immediately above
 * the loading and closed surfaces. The preview
 * warning stays one tap away in a disclosure and is the summary's accessible
 * description, so screen readers hear it without opening it.
 */
export function LobbyMatchHeader({
  roomCode,
  finished,
  finishedGuest,
}: {
  readonly finished?: boolean;
  /** The home address returns guests to this board, even after the game. */
  readonly finishedGuest?: 'result' | 'header';
  /** Only a local room has a code to share on this computer. */
  readonly roomCode?: string;
}): React.ReactElement {
  const warningId = useId();
  const localOnlyId = useId();
  const notice = getModeNotice('hosted');
  const warningLabel =
    notice && (finished ? notice.label : notice.label + ' · May Stop Early');
  return (
    <header
      data-testid="lobby-match-header"
      className="relative flex shrink-0 flex-wrap items-center justify-between gap-x-1 gap-y-1 text-sm"
    >
      {finishedGuest === 'header' && <span>{GUEST_EXIT}</span>}
      {notice && (
        <details className="group min-w-0 flex-1">
          <summary
            aria-describedby={warningId}
            title={warningLabel ?? undefined}
            className="flex min-h-11 cursor-pointer list-none items-center gap-2 p-0! [&::-webkit-details-marker]:hidden"
          >
            <AppIcon name="warning" size="control" className="text-amber-300" />
            <span className="flex-1">{warningLabel}</span>
            <AppIcon
              name="chevron-down"
              size="inline"
              className="group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <p id={warningId} className="border-edge-box border-t py-1 text-sm">
            {notice.sentence}
          </p>
        </details>
      )}
      {!finishedGuest && (
        <Link
          href="/multiplayer"
          title="Back to Multiplayer"
          aria-label="Back to Multiplayer"
          className="grid size-11 shrink-0 place-items-center"
        >
          <AppIcon name="sign-out" size="control" aria-hidden="true" />
        </Link>
      )}
      {roomCode && (
        <span
          role="group"
          aria-label={`Local room code ${roomCode}`}
          aria-describedby={localOnlyId}
          className="flex basis-full flex-wrap items-center gap-x-2"
        >
          <BattleCopy value={roomCode} label="Copy Room Code">
            <span className="block">
              Local Room Code <strong className="select-all">{roomCode}</strong>
            </span>
            <span className="text-text-theme-secondary" id={localOnlyId}>
              Join on this computer
            </span>
          </BattleCopy>
        </span>
      )}
    </header>
  );
}
