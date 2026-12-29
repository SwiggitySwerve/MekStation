import React from 'react';

import type { ISideLook } from './sideLook';

/** The same SVG sign on a name tag, a flat sprite and the locator. */
export function SideSymbol({
  tone,
  cx,
  cy,
  r,
  ...props
}: React.SVGAttributes<SVGElement> & {
  readonly tone: ISideLook['tone'] | 'contact';
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}): React.ReactElement {
  if (tone === 'side') {
    return (
      <rect x={cx - r} y={cy - r} width={2 * r} height={2 * r} {...props} />
    );
  }
  return tone === 'opposing' ? (
    <polygon
      points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
      {...props}
    />
  ) : (
    <circle cx={cx} cy={cy} r={r} {...props} />
  );
}
