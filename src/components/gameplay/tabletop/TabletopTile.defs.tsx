/**
 * Shared defs for tabletop tiles: one hex clip and a small family of
 * seeded texture patterns. Every tile draws around its own local origin,
 * so a single clip and one pattern set serve the whole board and each
 * tile adds only references, never its own defs.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import React from 'react';

import { hexPath } from '../HexMapDisplay/renderHelpers';
import {
  TABLETOP_TEXTURE_VARIANTS,
  type TabletopTextureKind,
} from './TabletopTile.surface';

export const TABLETOP_TILE_CLIP_ID = 'tabletop-tile-clip';

export function tabletopTexturePatternId(
  texture: TabletopTextureKind,
  variant: number,
): string {
  return `tabletop-tile-${texture}-${variant}`;
}

/** Variant n turns and slides its pattern so neighbours never align. */
const VARIANT_TRANSFORMS: readonly string[] = [
  '',
  'rotate(60) translate(7 3)',
  'rotate(120) translate(3 9)',
  'rotate(180) translate(11 5)',
];

function GrainPattern({ id }: { readonly id: string }): React.ReactElement {
  return (
    <pattern id={id} width={23} height={19} patternUnits="userSpaceOnUse">
      <g fill="#fbf6df" opacity={0.16}>
        <path d="M3,4l1.6,-1 1.6,1 -1.6,1z" />
        <path d="M14,12l2.2,-1 2.2,1 -2.2,1z" />
      </g>
      <g fill="#2f3a28" opacity={0.13}>
        <path d="M9,8l1.4,-0.8 1.4,0.8 -1.4,0.8z" />
        <path d="M19,3l1.2,-0.7 1.2,0.7 -1.2,0.7z" />
        <path d="M5,15l1.8,-0.9 1.8,0.9 -1.8,0.9z" />
      </g>
    </pattern>
  );
}

function WaterPattern({ id }: { readonly id: string }): React.ReactElement {
  return (
    <pattern id={id} width={30} height={15} patternUnits="userSpaceOnUse">
      <g
        fill="none"
        stroke="#e7f1f0"
        strokeWidth={0.8}
        strokeLinecap="round"
        opacity={0.28}
      >
        <path d="M3,5q4,-2.4 8,0" />
        <path d="M17,11q5,-2.6 10,0" />
      </g>
    </pattern>
  );
}

function SlabPattern({ id }: { readonly id: string }): React.ReactElement {
  return (
    <pattern id={id} width={24} height={16} patternUnits="userSpaceOnUse">
      <path
        d="M0,0.4H24M0,8.4H24M8,0.4V8.4M20,8.4V16.4"
        fill="none"
        stroke="#4c4537"
        strokeWidth={0.6}
        opacity={0.2}
      />
      <path d="M2,3h3" stroke="#fff8e6" strokeWidth={0.6} opacity={0.18} />
    </pattern>
  );
}

function FurrowPattern({ id }: { readonly id: string }): React.ReactElement {
  return (
    <pattern
      id={id}
      width={7}
      height={7}
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(28)"
    >
      <path d="M0,3.5H7" stroke="#3d4a2a" strokeWidth={1.3} opacity={0.17} />
      <path d="M0,1.2H7" stroke="#f3efcf" strokeWidth={0.5} opacity={0.15} />
    </pattern>
  );
}

function PebblePattern({ id }: { readonly id: string }): React.ReactElement {
  return (
    <pattern id={id} width={21} height={17} patternUnits="userSpaceOnUse">
      <g fill="#463e30" opacity={0.2}>
        <ellipse cx={4} cy={5} rx={1.8} ry={1.1} />
        <ellipse cx={15} cy={12} rx={2.2} ry={1.3} />
        <ellipse cx={11} cy={3} rx={1} ry={0.7} />
      </g>
      <g fill="#fbf2da" opacity={0.18}>
        <ellipse cx={3.6} cy={4.4} rx={0.9} ry={0.5} />
        <ellipse cx={14.4} cy={11.3} rx={1.1} ry={0.6} />
      </g>
    </pattern>
  );
}

const BASE_PATTERNS: Readonly<
  Record<
    TabletopTextureKind,
    (props: { readonly id: string }) => React.ReactElement
  >
> = {
  grain: GrainPattern,
  water: WaterPattern,
  slab: SlabPattern,
  furrow: FurrowPattern,
  pebble: PebblePattern,
};

/** Mounted once inside the board's `<defs>` by the map root. */
export function TabletopTileDefs(): React.ReactElement {
  return (
    <>
      <clipPath id={TABLETOP_TILE_CLIP_ID} clipPathUnits="userSpaceOnUse">
        <path d={hexPath(0, 0)} />
      </clipPath>
      {(Object.keys(BASE_PATTERNS) as TabletopTextureKind[]).map((texture) => {
        const Base = BASE_PATTERNS[texture];
        const baseId = tabletopTexturePatternId(texture, 0);
        return (
          <React.Fragment key={texture}>
            <Base id={baseId} />
            {VARIANT_TRANSFORMS.slice(1, TABLETOP_TEXTURE_VARIANTS).map(
              (transform, index) => (
                <pattern
                  key={transform}
                  id={tabletopTexturePatternId(texture, index + 1)}
                  href={`#${baseId}`}
                  patternTransform={
                    texture === 'furrow' ? `${transform} rotate(28)` : transform
                  }
                />
              ),
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}
