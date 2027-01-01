/**
 * The bar with the next step under the seats of a match. On a phone it stands
 * on the app's navigation from edge to edge; its own colour goes on below it,
 * so no seat shows in between. On a wide screen it is a card that sticks to
 * the bottom when a long page scrolls, or with `bare` only its buttons.
 */
export function MatchActionBar({
  children,
  bare = false,
  docked = false,
  'data-testid': testId,
}: {
  readonly children: React.ReactNode;
  readonly bare?: boolean;
  /**
   * Flat on the bottom edge on a wide screen too, not a floating card. It
   * takes up the page's own space under it (`PageFrame`'s `py-6`).
   */
  readonly docked?: boolean;
  readonly 'data-testid'?: string;
}): React.ReactElement {
  return (
    <div
      data-testid={testId}
      data-action-bar
      data-menu-avoid
      className={`border-edge-box bg-surface-base sticky bottom-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-t p-3 after:absolute after:inset-x-0 after:top-full after:h-6 after:bg-inherit max-md:-mx-4 max-md:mt-auto max-md:px-4 sm:flex-nowrap sm:max-md:-mx-6 sm:max-md:px-6 md:after:hidden ${bare ? 'md:static md:border-0 md:bg-transparent md:p-0' : docked ? 'md:-mb-6' : 'md:rounded-box md:bottom-4 md:border md:shadow-lg'}`}
    >
      {children}
    </div>
  );
}
