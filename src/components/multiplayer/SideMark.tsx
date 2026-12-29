import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { useSideLook } from '@/components/gameplay/battleSidesContext';
import { sideLook } from '@/components/gameplay/sideLook';

export const sideInk = (
  side: GameSide,
  viewer: GameSide | null = null,
): string => sideLook(side, viewer).ink;

/** The shape and colour that stand for a side; its name goes beside it. */
export function SideMark({
  side,
  compact = false,
}: {
  readonly side: GameSide;
  readonly compact?: boolean;
}): React.ReactElement {
  const look = useSideLook(side);
  return (
    <span
      aria-hidden="true"
      className={`${compact ? 'size-2' : 'size-2.5'} shrink-0 ${look.varClass} ${look.markClass}`}
    />
  );
}

/** The roster identifies the viewer even when an enemy unit has focus. */
export function ViewerSideLabel({
  side,
  name,
  id,
}: {
  readonly side: GameSide;
  readonly name: string;
  readonly id?: string;
}): React.ReactElement {
  return (
    <span
      id={id}
      className="flex min-w-0 items-center gap-1 text-sm leading-tight font-normal"
    >
      <SideMark side={side} />
      <span className="truncate">You · {name}</span>
    </span>
  );
}
