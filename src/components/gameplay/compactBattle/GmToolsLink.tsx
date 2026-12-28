import Link from 'next/link';
import { useRouter } from 'next/router';
import React from 'react';

import { FOCUS_RING } from '@/components/gameplay/AttackIntentComposer/composer.theme';
import { resolveGameSessionShellMode } from '@/components/gameplay/gameSessionShellMode';
import { AppIcon } from '@/components/ui/AppIcon';
import { isP2PMatchId } from '@/hooks/useP2PReconnectSession.defaults';

export const GAMES_ROUTE = '/gameplay/games';
const LOCAL_BATTLE_ROUTE = '/gameplay/games/[id]';

/** One row of the battle menu. */
export const BATTLE_MENU_ITEM = `border-tactical-border bg-tactical-surface-raised text-tactical-text hover:bg-tactical-surface-hover min-h-11 w-full cursor-pointer rounded-control border px-3 text-left text-sm font-medium transition-colors ${FOCUS_RING}`;

/**
 * Opens or closes the game master tools of a battle played on this device.
 * Only the address changes, so the battle and its board stay as they are.
 * It stands in the battle menu alone: the cross of the tools closes their panel,
 * and this leaves the mode.
 */
export function GmToolsLink({
  iconOnly,
}: {
  readonly iconOnly?: boolean;
}): React.ReactElement | null {
  const { pathname, query } = useRouter();
  if (
    pathname !== LOCAL_BATTLE_ROUTE ||
    query.spectator !== undefined ||
    typeof query.id !== 'string' ||
    isP2PMatchId(query.id)
  )
    return null;
  const { id, mode: _mode, gm: _gm, ...rest } = query;
  const open = resolveGameSessionShellMode(query) === 'gm';
  const label = open ? 'Close Game Master Tools' : 'Game Master Tools';
  return (
    <Link
      className={`${BATTLE_MENU_ITEM} flex items-center gap-1`}
      href={{
        pathname: `${GAMES_ROUTE}/${id}`,
        query: open ? rest : { ...rest, mode: 'gm' },
      }}
      replace
      shallow
      prefetch={false}
      aria-label={label}
      title={label}
    >
      <AppIcon name={open ? 'close' : 'edit'} className="inline-block size-4" />{' '}
      {!iconOnly && label}
    </Link>
  );
}
