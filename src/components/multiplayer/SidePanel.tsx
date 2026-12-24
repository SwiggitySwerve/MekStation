/** The colours and shapes the two sides have on the battle map. */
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

/**
 * One side of a hosted match: its name in its colour over a list of seats.
 * The lobby and Choose 'Mechs show the same panel.
 */
export function SidePanel({
  name,
  battleSide,
  control,
  children,
}: {
  readonly name: string;
  readonly battleSide: keyof typeof SIDE_LOOK;
  /** Acts on the whole side, at the right end of its heading. */
  readonly control?: React.ReactNode;
  /** One `<li>` per seat. */
  readonly children: React.ReactNode;
}): React.ReactElement {
  const look = SIDE_LOOK[battleSide];
  return (
    <section
      aria-label={name}
      className={`border-border-theme bg-surface-base min-w-0 rounded-lg border border-t-2 ${look.edge}`}
    >
      <div className="border-border-theme-subtle flex items-center justify-between gap-3 border-b px-4 py-2">
        <h2 className="text-text-theme-primary flex items-center gap-2 text-base font-semibold">
          <span aria-hidden="true" className={`size-2.5 ${look.mark}`} />
          {name}
        </h2>
        {control}
      </div>
      <ul className="divide-border-theme-subtle divide-y">{children}</ul>
    </section>
  );
}
