import { useMemo } from 'react';

import type { IBoardSize } from '@/utils/gameplay/boardShape';

/**
 * The same size object for as long as both numbers stay, so that a caller may
 * write the size in place without the board being worked out again.
 */
export function useBoardSize({ radius, halfWidth }: IBoardSize): IBoardSize {
  return useMemo(() => ({ radius, halfWidth }), [radius, halfWidth]);
}
