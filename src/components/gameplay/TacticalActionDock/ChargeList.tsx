/**
 * The orders to explode one demolition charge each. Up to three stand beside
 * the unit like any order; more would cover the map, so they scroll in the
 * height of two and a half, which shows that the list goes on.
 */
import React from 'react';

const MOST_WITHOUT_SCROLLING = 3;

export function ChargeList({
  children,
}: {
  /** One order button for each charge. */
  readonly children: readonly React.ReactNode[];
}): React.ReactElement {
  if (children.length <= MOST_WITHOUT_SCROLLING) return <>{children}</>;
  return (
    // Its height is counted in CompactBattle.module.css (`--list-space`). The
    // online bar opens its question inside, which needs more.
    <div
      data-charge-list
      role="group"
      aria-label="Demolition Charges"
      className="flex max-h-[120px] flex-col items-start gap-1 overflow-y-auto overscroll-contain has-[[data-order-confirmation]]:max-h-60 [&>*]:shrink-0"
    >
      {children}
    </div>
  );
}
