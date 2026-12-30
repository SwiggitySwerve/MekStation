/**
 * How a hosted battle ended: the reader's own result, who won and why, and the
 * way to its replay. A friend at the home door has no replay library.
 */
import Link from 'next/link';
import React from 'react';

import type { BoardResult } from '@/components/gameplay/post-battle/battleResultBanner';
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { battleActionClass } from '@/components/gameplay/compactBattle/BattleWindow';
import { AppIcon } from '@/components/ui/AppIcon';
import { KindSign } from '@/components/ui/LogKind';
import { isAtHomeDoor } from '@/utils/browserPage';

export const GUEST_EXIT = 'You can close this tab.';

export function MatchResult({
  sessionId,
  side,
  result,
  homeGuest = isAtHomeDoor(),
}: {
  readonly sessionId: string;
  readonly side: GameSide | null;
  readonly result: BoardResult;
  readonly homeGuest?: boolean;
}): React.ReactElement {
  const replay = `/replay-library?replay=${encodeURIComponent(sessionId)}`;
  return (
    <div data-testid="match-result" data-battle-result data-map-fit-inset>
      <h2 className="sr-only">{result.heading}</h2>
      <p>
        <KindSign kind={result.kind} word="" /> {result.reason}
      </p>
      {homeGuest ? (
        <p>{GUEST_EXIT}</p>
      ) : (
        <Link
          // Pass the known seat only on this client transition. A copied
          // address has no viewer and opens with the spectator palette.
          href={
            side
              ? {
                  pathname: '/replay-library',
                  query: { replay: sessionId, viewpoint: side },
                }
              : replay
          }
          as={replay}
          prefetch={false}
          className={battleActionClass}
          data-battle-action="primary"
          title="Watch Replay"
          aria-label="Watch Replay"
        >
          <AppIcon name="replay" size="control" />
        </Link>
      )}
    </div>
  );
}
