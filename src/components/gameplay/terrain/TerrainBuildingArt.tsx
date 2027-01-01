/**
 * Terrain Building Art
 *
 * Illustrated rooftops for the four building classes and the bunker. Each class has
 * `BUILDING_VARIANT_COUNT` footprints so a city block does not repeat
 * one stamp; the hex picks its variant deterministically from its
 * coordinate. Heavier classes stand taller, so they cast longer shadows.
 *
 * Shape signature (spec): every footprint is a rectangular outline.
 */

import React from 'react';

import { ART_SHADOW, SymbolBody } from './TerrainArtPrimitives';
import {
  type Block,
  BunkerRoof,
  GableRoof,
  HardenedRoof,
  HeavyRoof,
  MediumRoof,
} from './TerrainBuildingRoofs';
import { type BuildingVisualKey } from './TerrainCartography.model';

interface BuildingStyle {
  readonly label: string;
  readonly shadow: number;
  readonly footprints: readonly (readonly Block[])[];
  readonly roof: (block: Block, index: number) => React.ReactElement;
}

function CastShadow({
  block,
  length,
}: {
  readonly block: Block;
  readonly length: number;
}): React.ReactElement {
  const [x, y, w, h] = block;
  const dx = length;
  const dy = length * 1.2;
  return (
    <polygon
      points={`${x + w},${y} ${x + w + dx},${y + dy} ${x + w + dx},${y + h + dy} ${x + dx},${y + h + dy} ${x},${y + h} ${x + w},${y + h}`}
      fill={ART_SHADOW}
      opacity={0.38}
    />
  );
}

const BUILDING_STYLES: Readonly<Record<BuildingVisualKey, BuildingStyle>> = {
  'light-building': {
    label: 'Light building terrain',
    shadow: 6,
    footprints: [
      [[66, 76, 64, 42]],
      [
        [42, 60, 54, 36],
        [104, 104, 50, 38],
      ],
      [
        [56, 64, 84, 34],
        [60, 106, 36, 46],
      ],
    ],
    roof: (block) => GableRoof(block),
  },
  'medium-building': {
    label: 'Medium building terrain',
    shadow: 9,
    footprints: [
      [[52, 52, 96, 86]],
      [
        [40, 58, 70, 86],
        [118, 72, 44, 60],
      ],
      [
        [50, 46, 98, 46],
        [50, 100, 62, 58],
      ],
    ],
    roof: MediumRoof,
  },
  'heavy-building': {
    label: 'Heavy building terrain',
    shadow: 12,
    footprints: [
      [[38, 40, 124, 116]],
      [
        [36, 46, 88, 110],
        [130, 64, 36, 78],
      ],
      [
        [40, 36, 120, 60],
        [40, 104, 120, 56],
      ],
    ],
    roof: HeavyRoof,
  },
  'hardened-building': {
    label: 'Hardened building terrain',
    shadow: 10,
    footprints: [
      [[46, 46, 108, 106]],
      [[52, 40, 96, 118]],
      [[38, 54, 124, 92]],
    ],
    roof: (block) => HardenedRoof(block),
  },
  // Low, so its shadow is short.
  'bunker-building': {
    label: 'Bunker terrain',
    shadow: 4,
    footprints: [[[44, 58, 112, 84]], [[40, 62, 120, 76]], [[50, 54, 100, 92]]],
    roof: (block) => BunkerRoof(block),
  },
};

/** Courtyard joints around the building footprint. */
function Courtyard(): React.ReactElement {
  return (
    <g stroke="#8b877d" strokeWidth={1} opacity={0.55}>
      <line x1="0" y1="36" x2="200" y2="36" />
      <line x1="0" y1="168" x2="200" y2="168" />
      <line x1="30" y1="0" x2="30" y2="200" />
      <line x1="172" y1="0" x2="172" y2="200" />
    </g>
  );
}

/** Body for one building symbol variant. */
export function renderBuildingBody(
  key: BuildingVisualKey,
  variant: number,
): React.ReactElement {
  const style = BUILDING_STYLES[key];
  const blocks = style.footprints[variant];
  return (
    <SymbolBody
      clipKey={variant === 0 ? key : `${key}--v${variant}`}
      shape="rectangular-outline"
      label={style.label}
    >
      <Courtyard />
      {blocks.map((block) => (
        <CastShadow
          key={`s-${block.join('-')}`}
          block={block}
          length={style.shadow}
        />
      ))}
      {blocks.map((block, blockIndex) => (
        <React.Fragment key={`r-${block.join('-')}`}>
          {style.roof(block, blockIndex)}
        </React.Fragment>
      ))}
    </SymbolBody>
  );
}
