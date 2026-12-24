import type { ParsedUrlQuery } from 'querystring';

import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

/** The address of a battle on this device says whether the GM tools are open. */
export function resolveGameSessionShellMode(query: ParsedUrlQuery): ShellMode {
  if (query.mode === 'gm' || query.gm === '1' || query.gm === 'true') {
    return 'gm';
  }
  return 'combat';
}
