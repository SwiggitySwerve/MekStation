/**
 * Terrain Art Primitives
 *
 * Shared drawing pieces for the illustrated terrain symbols. Every
 * symbol is drawn in a 200x200 viewBox clipped to the flat-top hex.
 * Light falls from the north-west, so lit faces sit north/west and
 * cast shadows fall south-east.
 */

import React from 'react';

/** Flat-top hex at the 200x200 symbol viewBox. */
export const HEX_CLIP_POLYGON =
  '200,100 150,186.6 50,186.6 0,100 50,13.4 150,13.4';

/** Shared ink and shadow tones. */
export const ART_INK = '#2a2e24';
export const ART_SHADOW = '#1f231b';

interface SymbolBodyProps {
  /** Stable, unique key used for this symbol's clip id. */
  readonly clipKey: string;
  /** `data-shape` signature (spec: Accessibility Shape Signatures). */
  readonly shape: string;
  /** Accessible label for the drawn terrain. */
  readonly label: string;
  readonly children: React.ReactNode;
}

/**
 * Wraps a symbol's art in the shared hex clip. The clip id comes from the
 * symbol key so the markup is identical on every render.
 */
export function SymbolBody({
  clipKey,
  shape,
  label,
  children,
}: SymbolBodyProps): React.ReactElement {
  const clipId = `terrain-clip-${clipKey}`;
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <polygon points={HEX_CLIP_POLYGON} />
        </clipPath>
      </defs>
      <g
        clipPath={`url(#${clipId})`}
        data-shape={shape}
        aria-label={label}
        role="img"
      >
        {children}
      </g>
    </>
  );
}

export function Ground({
  fill,
}: {
  readonly fill: string;
}): React.ReactElement {
  return <rect width="200" height="200" fill={fill} />;
}

interface FirProps {
  readonly x: number;
  readonly y: number;
  /** Height of the tree from apex to base. */
  readonly s: number;
  readonly lit: string;
  readonly dark: string;
}

/**
 * Two-tier fir seen from a high oblique: a triangular canopy (the woods
 * shape signature) split into a lit west half and a shaded east half,
 * over a soft cast shadow.
 */
export function Fir({ x, y, s, lit, dark }: FirProps): React.ReactElement {
  const w = s * 0.6;
  const lowerApex = y - s * 0.55;
  const upperW = w * 0.7;
  return (
    <g>
      <ellipse
        cx={x + s * 0.42}
        cy={y + s * 0.38}
        rx={s * 0.62}
        ry={s * 0.28}
        fill={ART_SHADOW}
        opacity={0.3}
      />
      <polygon
        points={`${x},${lowerApex} ${x - w},${y + s * 0.4} ${x + w},${y + s * 0.4}`}
        fill={dark}
        stroke={ART_INK}
        strokeOpacity={0.5}
        strokeWidth={1.1}
        strokeLinejoin="round"
      />
      <polygon
        points={`${x},${lowerApex} ${x - w},${y + s * 0.4} ${x},${y + s * 0.4}`}
        fill={lit}
      />
      <polygon
        points={`${x},${y - s} ${x - upperW},${y - s * 0.05} ${x + upperW},${y - s * 0.05}`}
        fill={dark}
        stroke={ART_INK}
        strokeOpacity={0.5}
        strokeWidth={1.1}
        strokeLinejoin="round"
      />
      <polygon
        points={`${x},${y - s} ${x - upperW},${y - s * 0.05} ${x},${y - s * 0.05}`}
        fill={lit}
      />
    </g>
  );
}

interface ShrubProps {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly lit: string;
  readonly dark: string;
}

/** Low rounded bush with a north-west highlight. */
export function Shrub({ x, y, r, lit, dark }: ShrubProps): React.ReactElement {
  return (
    <g>
      <ellipse
        cx={x + r * 0.5}
        cy={y + r * 0.55}
        rx={r * 1.05}
        ry={r * 0.6}
        fill={ART_SHADOW}
        opacity={0.26}
      />
      <circle cx={x} cy={y} r={r} fill={dark} />
      <circle cx={x - r * 0.3} cy={y - r * 0.3} r={r * 0.6} fill={lit} />
    </g>
  );
}

interface StoneProps {
  /** Polygon points of the stone outline. */
  readonly points: string;
  /** Lit facet (north-west part of the outline). */
  readonly litPoints: string;
  readonly lit: string;
  readonly dark: string;
  readonly shadowOffset?: number;
}

/** Faceted stone or debris chunk with a cast shadow. */
export function Stone({
  points,
  litPoints,
  lit,
  dark,
  shadowOffset = 3,
}: StoneProps): React.ReactElement {
  return (
    <g>
      <polygon
        points={points}
        fill={ART_SHADOW}
        opacity={0.32}
        transform={`translate(${shadowOffset} ${shadowOffset * 1.2})`}
      />
      <polygon
        points={points}
        fill={dark}
        stroke={ART_INK}
        strokeOpacity={0.45}
        strokeWidth={0.9}
        strokeLinejoin="round"
      />
      <polygon points={litPoints} fill={lit} />
    </g>
  );
}

/** Short grass tuft: three strokes fanning from a base point. */
export function Tuft({
  x,
  y,
  color,
}: {
  readonly x: number;
  readonly y: number;
  readonly color: string;
}): React.ReactElement {
  return (
    <path
      d={`M${x - 3},${y - 5} L${x},${y} L${x + 1},${y - 7} M${x},${y} L${x + 4},${y - 4}`}
      stroke={color}
      strokeWidth={1.4}
      strokeLinecap="round"
      fill="none"
    />
  );
}
