/**
 * How a hosted battle ended: the reader's own result, who won and why, and the
 * way to its replay. A friend at the home door has no replay library.
 */
import Link from 'next/link';
import React from 'react';

import type { GameSide, IGameSession } from '@/types/gameplay';

import {
  battleEndKind,
  battleResultBanner,
} from '@/components/gameplay/post-battle/battleResultBanner';
import { AppIcon } from '@/components/ui/AppIcon';
import { KindSign } from '@/components/ui/LogKind';
import { isAtHomeDoor } from '@/utils/browserPage';
import {
  battleEndLabel,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

export const GUEST_EXIT = 'You can close this tab.';

export function MatchResult({
  session,
  side,
  homeGuest = isAtHomeDoor(),
}: {
  readonly session: IGameSession;
  readonly homeGuest?: boolean;
  /** Null for somebody who only watched. */
  readonly side: GameSide | null;
}): React.ReactElement | null {
  const { result: end } = session.currentState;
  if (!end) return null;
  const { winner } = end;
  const reason = end.reason as IPostBattleReport['reason'];
  // A watcher reads it from the winner's side.
  const banner = battleResultBanner(
    winner,
    side ?? (winner === 'draw' ? undefined : winner),
  );
  const why = battleEndLabel(
    { winner, reason, units: session.units, log: session.events },
    banner.result,
  );
  const replay = `/replay-library?replay=${encodeURIComponent(session.id)}`;
  // The round bar already shows the winner and turn.
  return (
    <div data-testid="match-result" data-battle-result data-map-fit-inset>
      <h2 className="sr-only">
        {side || winner === 'draw' ? banner.label : 'Battle Over'}
      </h2>
      <p>
        <KindSign kind={battleEndKind(why, reason, banner.result)} word="" />{' '}
        {why}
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
                  query: { replay: session.id, viewpoint: side },
                }
              : replay
          }
          as={replay}
          prefetch={false}
          title="Watch Replay"
          aria-label="Watch Replay"
        >
          <AppIcon name="play" size="control" />
        </Link>
      )}
    </div>
  );
}
