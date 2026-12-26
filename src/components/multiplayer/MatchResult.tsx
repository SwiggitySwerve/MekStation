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
import {
  lobbySideName,
  type LobbySideNames,
} from '@/components/gameplay/sideLook';
import { AppIcon } from '@/components/ui/AppIcon';
import { buttonClasses } from '@/components/ui/Button';
import { KindSign } from '@/components/ui/LogKind';
import { isAtHomeDoor } from '@/utils/browserPage';
import { battleSides } from '@/utils/gameplay/battleSides';
import {
  battleEndLabel,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

export const GUEST_EXIT = 'You can close this tab.';

export function MatchResult({
  session,
  side,
  sideNames,
  homeGuest = isAtHomeDoor(),
  overBoard = false,
}: {
  readonly session: IGameSession;
  readonly homeGuest?: boolean;
  /** Null for somebody who only watched. */
  readonly side: GameSide | null;
  readonly sideNames: LobbySideNames;
  /** A small card on the finished board, which stays open for a look back. */
  readonly overBoard?: boolean;
}): React.ReactElement | null {
  const { result: end, turn } = session.currentState;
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
  return (
    <div
      data-testid="match-result"
      data-battle-result={overBoard || undefined}
      className={`flex flex-col items-center text-center ${
        overBoard
          ? 'bg-tactical-surface mx-auto w-fit rounded-md px-4 py-2'
          : ''
      }`}
    >
      <h2
        className={`${overBoard ? 'text-lg' : 'text-3xl'} font-black tracking-tight ${side || winner === 'draw' ? banner.color : 'text-text-theme-primary'}`}
      >
        {side || winner === 'draw' ? banner.label : 'Battle Over'}
      </h2>
      {/* On the board the phase already names the winning side and round. */}
      {!overBoard && winner !== 'draw' && (
        <p className="text-text-theme-primary mt-1 text-base font-semibold">
          <KindSign kind="victory" word="" />{' '}
          {lobbySideName(winner, battleSides(session.units), sideNames)} Wins
        </p>
      )}
      <p className="text-text-theme-secondary mt-1 text-sm">
        <KindSign kind={battleEndKind(why, reason, banner.result)} word="" />{' '}
        {why}
        {!overBoard && (
          <>
            {' '}
            &middot; <KindSign kind="turns" word="" /> Turn {turn}
          </>
        )}
      </p>
      {homeGuest ? (
        <p className="text-text-theme-primary mt-1 text-sm">{GUEST_EXIT}</p>
      ) : (
        <Link
          href={`/replay-library?replay=${encodeURIComponent(session.id)}`}
          prefetch={false}
          className={`${overBoard ? 'mt-2' : 'mt-5'} ${buttonClasses(overBoard ? 'primary' : 'secondary')}`}
        >
          <AppIcon name="play" size="inline" aria-hidden="true" />
          Watch Replay
        </Link>
      )}
    </div>
  );
}
