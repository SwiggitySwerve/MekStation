import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { EXTRA_SIDE_LOOKS, isExtraSide } from '@/components/gameplay/sideLook';

/** The colours and shapes the first two sides have on the battle map. */
const SIDE_LOOK = {
  player: {
    edge: 'border-t-tactical-allied',
    mark: 'bg-tactical-allied rounded-full',
  },
  opponent: {
    edge: 'border-t-tactical-opposing',
    mark: 'bg-tactical-opposing rotate-45',
  },
} as const;

/** Any later side of a free-for-all: a square in its map colour. */
const EXTRA_LOOK = {
  edge: 'border-t-[var(--side-color)]',
  mark: 'bg-[var(--side-color)]',
};

/**
 * One side of a hosted match: its name in its colour over a list of seats.
 * The lobby and Choose 'Mechs show the same panel.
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
  const extra = isExtraSide(side) ? EXTRA_SIDE_LOOKS[side].varClass : '';
  const look = isExtraSide(side) ? EXTRA_LOOK : SIDE_LOOK[side];
  return (
    <section
      aria-label={name}
      className={`border-border-theme bg-surface-base min-w-0 rounded-lg border border-t-2 ${extra} ${look.edge}`}
    >
      <div className="border-border-theme-subtle flex items-center justify-between gap-3 border-b px-4 py-2">
        <div className="min-w-0 leading-tight">
          <h2 className="text-text-theme-primary flex items-center gap-2 text-base font-semibold">
            <span aria-hidden="true" className={`size-2.5 ${look.mark}`} />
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
