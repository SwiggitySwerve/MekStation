import React from 'react';

/**
 * Bounds a marker that moves by a CSS transform. The browser does not work out
 * how far such a marker travels. Without a clip it lifts everything painted
 * after the marker into layers of its own, which softens that part of the
 * board and costs memory. The box must hold the marker at every moment.
 */
export function MotionClip({
  x,
  y,
  width,
  height,
  children,
}: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <svg
      x={x}
      y={y}
      width={width}
      height={height}
      viewBox={`${x} ${y} ${width} ${height}`}
      overflow="hidden"
    >
      {children}
    </svg>
  );
}
