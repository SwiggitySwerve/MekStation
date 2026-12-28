import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { isExtraSide, sideColor } from '@/components/gameplay/sideLook';

/** The colours and shapes the first two sides have on the battle map. */
const SIDE_LOOK = {
  player: 'bg-tactical-allied rounded-full',
  opponent: 'bg-tactical-opposing rotate-45',
} as const;

/** The colour of a side, for a border or another mark beside its name. */
export const sideInk = (side: GameSide): string =>
  sideColor(side, 'var(--tactical-allied)', 'var(--tactical-opposing)');

/** The shape and colour that stand for a side; its name goes beside it. */
export function SideMark({
  side,
}: {
  readonly side: GameSide;
}): React.ReactElement {
  // Any later side of a free-for-all: a square in its map colour.
  const look = isExtraSide(side) ? '' : SIDE_LOOK[side];
  return (
    <span
      aria-hidden="true"
      className={`size-2.5 shrink-0 ${look}`}
      style={isExtraSide(side) ? { background: sideInk(side) } : undefined}
    />
  );
}

/** Identify the viewer even when Match Details covers the team roster. */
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
