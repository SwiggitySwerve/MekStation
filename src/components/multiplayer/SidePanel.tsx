import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { useSideLook } from '@/components/gameplay/battleSidesContext';

import { SideMark } from './SideMark';

export { SideMark, ViewerSideLabel, sideInk } from './SideMark';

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
  const look = useSideLook(side);
  return (
    <section
      aria-label={name}
      className="border-edge-box bg-surface-base rounded-box min-w-0 border border-t-2"
      style={{ borderTopColor: look.ink }}
    >
      <div className="border-edge-box flex items-center justify-between gap-3 border-b px-4 py-2">
        <div className="min-w-0 leading-tight">
          <h2 className="text-text-theme-primary text-card flex items-center gap-2">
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
      <ul className="divide-edge-box divide-y">{children}</ul>
    </section>
  );
}
