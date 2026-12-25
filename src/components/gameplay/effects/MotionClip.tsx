import React from 'react';

/**
 * Safari draws moving HTML inside an SVG at the wrong place
 * (https://bugs.webkit.org/show_bug.cgi?id=23113). Only WebKit has
 * GestureEvent, on every iPhone browser too.
 */
const placesHtmlInSvg = () => !('GestureEvent' in globalThis);

/**
 * Carries a marker that moves by `motion`, a class of boardMotion.module.css,
 * inside a box that must hold it at every moment. Without `motion` the marker
 * holds still.
 *
 * The moving element is HTML: when an SVG element moves by a transform,
 * Chromium lays out and repaints the whole board in every frame. Without the
 * box the browser lifts everything painted after the marker into layers of
 * its own, which softens that part of the board and costs memory.
 */
export function MotionClip({
  x,
  y,
  width,
  height,
  motion,
  style,
  children,
}: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly motion?: string;
  /** Values that `motion` reads. */
  readonly style?: React.CSSProperties;
  readonly children: React.ReactNode;
}): React.ReactElement {
  const box = { width, height };
  const viewBox = `${x} ${y} ${width} ${height}`;
  if (motion && placesHtmlInSvg())
    return (
      <foreignObject
        x={x}
        y={y}
        {...box}
        overflow="hidden"
        pointerEvents="none"
      >
        <div className={motion} style={{ ...box, ...style }}>
          <svg {...box} viewBox={viewBox} display="block" overflow="visible">
            {children}
          </svg>
        </div>
      </foreignObject>
    );
  return (
    <svg x={x} y={y} {...box} viewBox={viewBox} overflow="hidden">
      <g className={motion} style={style}>
        {children}
      </g>
    </svg>
  );
}
