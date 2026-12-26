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
export function SideMark({ side }: { readonly side: GameSide }) {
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
      className="flex min-w-0 items-center gap-1.5 text-sm leading-tight font-medium"
    >
      <SideMark side={side} />
      <span className="truncate">You · {name}</span>
    </span>
  );
}

/**
 * One side of a hosted match: its name in its colour over a list of seats.
 * The lobby and Choose Units show the same panel.
 */
export function SidePanel({
  name,
  battleSide,
  summary,
  control,
  children,
}: {
  readonly name: string;
  readonly battleSide: `${GameSide}`;
  /** What the side adds up to, under its name. */
  readonly summary?: string;
  /** Acts on the whole side, at the right end of its heading. */
  readonly control?: React.ReactNode;
  /** One `<li>` per seat. */
  readonly children: React.ReactNode;
}): React.ReactElement {
  const side = battleSide as GameSide;
  return (
    <section
      aria-label={name}
      className="border-border-theme bg-surface-base min-w-0 rounded-lg border border-t-2"
      style={{ borderTopColor: sideInk(side) }}
    >
      <div className="border-border-theme-subtle flex items-center justify-between gap-3 border-b px-4 py-2">
        <div className="min-w-0 leading-tight">
          <h2 className="text-text-theme-primary flex items-center gap-2 text-base font-semibold">
            <SideMark side={side} />
            {name}
          </h2>
          {summary && (
            <p className="text-text-theme-secondary text-xs tabular-nums">
              {summary}
            </p>
          )}
        </div>
        {control}
      </div>
      <ul className="divide-border-theme-subtle divide-y">{children}</ul>
    </section>
  );
}
