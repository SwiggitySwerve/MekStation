import Link from 'next/link';
import { useRouter } from 'next/router';
import React from 'react';

import { FOCUS_RING } from '@/components/gameplay/AttackIntentComposer/composer.theme';
import { resolveGameSessionShellMode } from '@/components/gameplay/gameSessionShellMode';
import { AppIcon } from '@/components/ui/AppIcon';
import { isP2PMatchId } from '@/hooks/useP2PReconnectSession.defaults';

export const GAMES_ROUTE = '/gameplay/games';
const LOCAL_BATTLE_ROUTE = '/gameplay/games/[id]';

export const BATTLE_MENU_ITEM = `border-tactical-border bg-transparent text-tactical-text hover:bg-tactical-text/10 min-h-11 w-full cursor-pointer rounded-control border px-3 text-left text-sm font-normal transition-colors ${FOCUS_RING}`;

/**
 * Opens or closes the game master tools of a battle played on this device.
 * Only the address changes, so the battle and its board stay as they are.
 * It stands in the battle menu and in the sandbox's tools: the cross of the
 * GM tools closes their panel, and this leaves the mode.
 */
export function GmToolsLink({
  iconOnly,
  look,
}: {
  readonly iconOnly?: boolean;
  /** Classes of a tool in a row of icons, in place of the menu's entry. */
  readonly look?: string;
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
      className={look ?? `${BATTLE_MENU_ITEM} flex items-center gap-1`}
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
      <AppIcon
        name={open ? 'close' : 'edit'}
        className={look ? 'size-5' : 'inline-block size-4'}
      />{' '}
      {!iconOnly && label}
    </Link>
  );
}
