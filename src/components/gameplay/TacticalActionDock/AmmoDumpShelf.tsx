/**
 * The ammunition dump orders while the unit chooses its shots. The Orders
 * panel that holds them at other times cannot be opened then, and one button
 * per bin is too many to stand on the board, so they open from one button
 * beside the unit.
 */
import React from 'react';

export function AmmoDumpShelf({
  children,
}: {
  /** One order button for each bin. */
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <details>
      <summary className="bg-tactical-surface/90 text-tactical-text flex min-h-11 cursor-pointer list-none items-center rounded-full px-3 text-[13px]">
        Dump Ammunition
      </summary>
      <div className="mt-1 flex max-h-48 max-w-60 flex-col items-start gap-1 overflow-y-auto [&_button]:text-left [&_button]:!whitespace-normal">
        {children}
      </div>
    </details>
  );
}
