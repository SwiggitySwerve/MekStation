/**
 * The bar with the next step under the seats of a match. On a phone it stands
 * on the app's navigation from edge to edge; its own colour goes on below it,
 * so no seat shows in between. On a wide screen it is a card that sticks to
 * the bottom when a long page scrolls.
 */
export function MatchActionBar({
  children,
  'data-testid': testId,
}: {
  readonly children: React.ReactNode;
  readonly 'data-testid'?: string;
}): React.ReactElement {
  return (
    <div
      data-testid={testId}
      data-menu-avoid
      className="border-border-theme bg-surface-base sticky bottom-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-t p-2 after:absolute after:inset-x-0 after:top-full after:h-6 after:bg-inherit max-md:-mx-4 max-md:mt-auto max-md:px-4 sm:flex-nowrap md:bottom-4 md:rounded-lg md:border md:shadow-lg md:after:hidden"
    >
      {children}
    </div>
  );
}
