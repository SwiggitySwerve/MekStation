/**
 * The ground of a map picture that answers no pointer, and the colour of the
 * water under ice, which every picture draws.
 */
import React from 'react';

import {
  frameOf,
  HEX_SIZE,
  hexPoints,
  lowerThirdPoints,
} from './battlefieldPicture.geometry';
import { type IPictureHex } from './battlefieldPicture.model';

/** The deep water seen through the lower part of ice over water. */
export const UNDER_ICE = '#1e3a8a';

/**
 * The hexes of a still picture: one shape for each fill and one for the water
 * under ice, a small part of the elements of a hex each.
 */
export function StillGround({
  placed,
  turn,
}: {
  placed: ReturnType<typeof frameOf<IPictureHex>>['placed'];
  turn: number;
}): React.ReactElement {
  const shapes = new Map<string, string>();
  let underIce = '';
  for (const { hex, x, y } of placed) {
    shapes.set(
      hex.fill,
      `${shapes.get(hex.fill) ?? ''}M${hexPoints(x, y, HEX_SIZE, turn)}Z`,
    );
    if (hex.frozen && hex.depth !== undefined)
      underIce += `M${lowerThirdPoints(x, y, turn)}Z`;
  }
  return (
    <>
      {Array.from(shapes, ([fill, d]) => (
        <path key={fill} d={d} fill={fill} stroke="#374151" strokeWidth={0.5} />
      ))}
      {underIce && (
        <path data-testid="ice-water" d={underIce} fill={UNDER_ICE} />
      )}
    </>
  );
}
