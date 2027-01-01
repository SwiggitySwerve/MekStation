/**
 * Terrain Building Roofs
 *
 * Rooftop drawers for the building classes in `TerrainBuildingArt`.
 * Light falls from the north-west: north and west faces are lit.
 */

import React from 'react';

import { ART_INK, ART_SHADOW } from './TerrainArtPrimitives';

/** Building footprint in symbol units: x, y, width, height. */
export type Block = readonly [x: number, y: number, w: number, h: number];

/** Pitched roof of warm clay tile: lit north slope, shaded south slope. */
export function GableRoof(block: Block): React.ReactElement {
  const [x, y, w, h] = block;
  const horizontal = w >= h;
  const ridge = horizontal ? y + h / 2 : x + w / 2;
  const tiles = horizontal
    ? [0.22, 0.38, 0.62, 0.78].map((t) => y + h * t)
    : [0.22, 0.38, 0.62, 0.78].map((t) => x + w * t);
  return (
    <g>
      {horizontal ? (
        <>
          <rect x={x} y={y} width={w} height={h / 2} fill="#c49c7b" />
          <rect x={x} y={ridge} width={w} height={h / 2} fill="#98725a" />
        </>
      ) : (
        <>
          <rect x={x} y={y} width={w / 2} height={h} fill="#c49c7b" />
          <rect x={ridge} y={y} width={w / 2} height={h} fill="#98725a" />
        </>
      )}
      <g stroke="#7d5d48" strokeWidth={0.9} opacity={0.7}>
        {tiles.map((t) =>
          horizontal ? (
            <line key={t} x1={x} y1={t} x2={x + w} y2={t} />
          ) : (
            <line key={t} x1={t} y1={y} x2={t} y2={y + h} />
          ),
        )}
      </g>
      {horizontal ? (
        <line
          x1={x}
          y1={ridge}
          x2={x + w}
          y2={ridge}
          stroke="#e0c7a8"
          strokeWidth={1.6}
        />
      ) : (
        <line
          x1={ridge}
          y1={y}
          x2={ridge}
          y2={y + h}
          stroke="#e0c7a8"
          strokeWidth={1.6}
        />
      )}
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        fill="none"
        stroke={ART_INK}
        strokeWidth={2}
      />
    </g>
  );
}

interface FlatRoofTones {
  readonly roof: string;
  readonly lit: string;
  readonly dark: string;
  readonly parapet: number;
}

function FlatRoof(
  block: Block,
  tones: FlatRoofTones,
  detail: React.ReactNode,
): React.ReactElement {
  const [x, y, w, h] = block;
  const p = tones.parapet;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={tones.roof} />
      <path
        d={`M${x},${y + h} L${x},${y} L${x + w},${y} L${x + w - p},${y + p} L${x + p},${y + p} L${x + p},${y + h - p} Z`}
        fill={tones.lit}
      />
      <path
        d={`M${x + w},${y} L${x + w},${y + h} L${x},${y + h} L${x + p},${y + h - p} L${x + w - p},${y + h - p} L${x + w - p},${y + p} Z`}
        fill={tones.dark}
      />
      {detail}
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        fill="none"
        stroke={ART_INK}
        strokeWidth={2.2}
      />
    </g>
  );
}

function RoofUnit({
  x,
  y,
  w,
  h,
}: {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}): React.ReactElement {
  return (
    <g>
      <rect
        x={x + 2}
        y={y + 2.5}
        width={w}
        height={h}
        fill={ART_SHADOW}
        opacity={0.4}
      />
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        fill="#cfc6b4"
        stroke={ART_INK}
        strokeOpacity={0.6}
        strokeWidth={0.9}
      />
      <line
        x1={x + 2}
        y1={y + h / 2}
        x2={x + w - 2}
        y2={y + h / 2}
        stroke="#8c8372"
        strokeWidth={0.8}
      />
    </g>
  );
}

const MEDIUM_TONES: FlatRoofTones = {
  roof: '#bfae90',
  lit: '#d4c4a6',
  dark: '#8e7f65',
  parapet: 5,
};

export function MediumRoof(block: Block, index: number): React.ReactElement {
  const [x, y, w, h] = block;
  return FlatRoof(
    block,
    MEDIUM_TONES,
    <>
      <RoofUnit x={x + w * 0.2} y={y + h * 0.24} w={12} h={9} />
      {index === 0 && (
        <RoofUnit x={x + w * 0.56} y={y + h * 0.58} w={14} h={10} />
      )}
      <rect
        x={x + w * 0.6}
        y={y + h * 0.2}
        width={10}
        height={10}
        fill="#6d6352"
        stroke={ART_INK}
        strokeOpacity={0.6}
        strokeWidth={0.8}
      />
    </>,
  );
}

const HEAVY_TONES: FlatRoofTones = {
  roof: '#a59a86',
  lit: '#bcb29e',
  dark: '#776c5a',
  parapet: 7,
};

export function HeavyRoof(block: Block, index: number): React.ReactElement {
  const [x, y, w, h] = block;
  const cols = Math.max(1, Math.floor((w - 24) / 18));
  const rows = Math.max(1, Math.floor((h - 24) / 22));
  const skylights: React.ReactElement[] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (index === 0 && c === cols - 1 && r === 0) continue;
      skylights.push(
        <rect
          key={`${c}-${r}`}
          x={x + 13 + c * 18}
          y={y + 13 + r * 22}
          width={11}
          height={13}
          fill="#57605f"
          stroke="#3b4242"
          strokeWidth={0.8}
        />,
      );
    }
  }
  return FlatRoof(
    block,
    HEAVY_TONES,
    <>
      {skylights}
      {index === 0 && (
        <>
          <circle
            cx={x + w - 20}
            cy={y + 22}
            r={10}
            fill={ART_SHADOW}
            opacity={0.4}
            transform="translate(3 4)"
          />
          <circle
            cx={x + w - 20}
            cy={y + 22}
            r={10}
            fill="#c7bea9"
            stroke={ART_INK}
            strokeWidth={1.1}
          />
          <circle cx={x + w - 22} cy={y + 20} r={4} fill="#ddd5c2" />
        </>
      )}
    </>,
  );
}

export function HardenedRoof(block: Block): React.ReactElement {
  const [x, y, w, h] = block;
  const b = 14;
  const cx = x + w / 2;
  const cy = y + h / 2;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#6f6a5e" />
      <path
        d={`M${x},${y} L${x + w},${y} L${x + w - b},${y + b} L${x + b},${y + b} L${x + b},${y + h - b} L${x},${y + h} Z`}
        fill="#a19b8c"
      />
      <path
        d={`M${x + w},${y} L${x + w},${y + h} L${x},${y + h} L${x + b},${y + h - b} L${x + w - b},${y + h - b} L${x + w - b},${y + b} Z`}
        fill="#55504a"
      />
      <rect
        x={x + b}
        y={y + b}
        width={w - 2 * b}
        height={h - 2 * b}
        fill="#878174"
      />
      <g stroke="#5d584f" strokeWidth={0.9} opacity={0.8}>
        <line x1={x + b} y1={cy} x2={x + w - b} y2={cy} />
        <line x1={cx} y1={y + b} x2={cx} y2={y + h - b} />
      </g>
      <circle
        cx={cx}
        cy={cy}
        r={9}
        fill="#4a463e"
        stroke={ART_INK}
        strokeWidth={1.2}
      />
      <circle
        cx={cx}
        cy={cy}
        r={5}
        fill="none"
        stroke="#b89448"
        strokeWidth={1.6}
      />
      <g fill="#2f2c27">
        <rect x={cx - 8} y={y + 3} width={16} height={3} />
        <rect x={cx - 8} y={y + h - 6} width={16} height={3} />
        <rect x={x + 3} y={cy - 8} width={3} height={16} />
        <rect x={x + w - 6} y={cy - 8} width={3} height={16} />
      </g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        fill="none"
        stroke={ART_INK}
        strokeWidth={2.6}
      />
    </g>
  );
}

/**
 * A squat bunker: an earth bank round a dark concrete slab with cut corners, a
 * wide firing slit on each long side and a yellow line that marks it from afar.
 */
export function BunkerRoof(block: Block): React.ReactElement {
  const [x, y, w, h] = block;
  /** The slab with its corners cut, `by` units inside the block. */
  const slab = (by: number) => {
    const [left, top, right, foot] = [x + by, y + by, x + w - by, y + h - by];
    const cut = 16;
    return `M${left + cut},${top} H${right - cut} L${right},${top + cut} V${foot - cut} L${right - cut},${foot} H${left + cut} L${left},${foot - cut} V${top + cut} Z`;
  };
  return (
    <g>
      <path d={slab(-10)} fill="#7a6a49" stroke={ART_INK} strokeWidth={1.4} />
      <path d={slab(0)} fill="#33363a" stroke="#d9b13b" strokeWidth={4} />
      <path d={slab(12)} fill="#4a4e53" />
      <g fill="#0c0d0f" stroke="#8d9298" strokeWidth={1.4}>
        <rect x={x + 24} y={y + 15} width={w - 48} height={10} />
        <rect x={x + 24} y={y + h - 25} width={w - 48} height={10} />
      </g>
      <circle
        cx={x + w / 2}
        cy={y + h / 2}
        r={8}
        fill="#26282b"
        stroke="#8d9298"
        strokeWidth={1.6}
      />
    </g>
  );
}
