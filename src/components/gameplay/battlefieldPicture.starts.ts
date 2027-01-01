/**
 * Where the sides start on a picture of a map, and whether its hexes are laid
 * out small: shared by the map preview and the compared maps of the sandbox.
 */
import { useEffect, useState } from 'react';

import type { IHexGrid } from '@/types/gameplay';

import { sizeOfGrid } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { coordToKey } from '@/utils/gameplay/hexMath';

/** The hexes of row `r`, keyed as a picture's zones want them. */
export function rowHexes(grid: IHexGrid, r: number): ReadonlySet<string> {
  return new Set(
    Array.from(grid.hexes.values())
      .filter((hex) => hex.coord.r === r)
      .map((hex) => coordToKey(hex.coord)),
  );
}

/** The usual start rows of both sides, named as the sandbox names them. */
export function sandboxStartZones(grid: IHexGrid) {
  const size = sizeOfGrid(grid);
  return {
    player: {
      hexes: rowHexes(grid, startRowOf('player', size)),
      name: 'Your Start Row',
    },
    opponent: {
      hexes: rowHexes(grid, startRowOf('opponent', size)),
      name: 'Enemy Start Row',
    },
  };
}

/** The size `ref` is laid out at; undefined until it has been measured. */
export function useLaidOutSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState<{ width: number; height: number }>();
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setSize({ width, height });
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
