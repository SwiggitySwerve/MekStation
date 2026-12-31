/**
 * Terrain Feature Textures
 *
 * Labels and industrial landmarks for features without a visual key
 * (fields, sand, mud, snow, ice, swamp, heavy industrial). Each is a
 * full-hex `<symbol>` with id `terrain-feature-<type>`, drawn over the
 * illustrated ground by `TerrainArtLayer`. GroundTexture adds continuous marks.
 */

import React from 'react';

import { TerrainType } from '@/types/gameplay';

import { ART_INK, ART_SHADOW, SymbolBody } from './TerrainArtPrimitives';
import {
  TERRAIN_FEATURE_TEXTURE_TYPES,
  featureTextureSymbolId,
} from './TerrainCartography.model';

interface FeatureTexture {
  readonly shape: string;
  readonly label: string;
  readonly body?: () => React.ReactElement;
}

function HeavyIndustrial(): React.ReactElement {
  return (
    <>
      <g stroke="#6c6962" strokeWidth={1.2} opacity={0.7}>
        <line x1="0" y1="60" x2="200" y2="60" />
        <line x1="0" y1="140" x2="200" y2="140" />
      </g>
      <g stroke="#55524c" strokeWidth={3} strokeLinecap="round">
        <line x1="40" y1="100" x2="160" y2="100" />
        <line x1="100" y1="100" x2="100" y2="160" />
      </g>
      {[
        [62, 82, 16],
        [132, 78, 20],
        [126, 140, 14],
      ].map(([x, y, r]) => (
        <g key={`${x}-${y}`}>
          <circle
            cx={x + 4}
            cy={y + 5}
            r={r}
            fill={ART_SHADOW}
            opacity={0.38}
          />
          <circle
            cx={x}
            cy={y}
            r={r}
            fill="#aaa69b"
            stroke={ART_INK}
            strokeWidth={1.4}
          />
          <circle
            cx={x}
            cy={y}
            r={r * 0.6}
            fill="none"
            stroke="#7d7a72"
            strokeWidth={1}
          />
          <circle
            cx={x - r * 0.35}
            cy={y - r * 0.35}
            r={r * 0.25}
            fill="#c9c5ba"
          />
        </g>
      ))}
    </>
  );
}

const FEATURE_TEXTURES: Readonly<Partial<Record<TerrainType, FeatureTexture>>> =
  {
    [TerrainType.PlantedField]: {
      shape: 'furrowed-rows',
      label: 'Planted field terrain',
    },
    [TerrainType.Sand]: {
      shape: 'dune-stipple',
      label: 'Sand terrain',
    },
    [TerrainType.Mud]: {
      shape: 'rutted-puddles',
      label: 'Mud terrain',
    },
    [TerrainType.Snow]: {
      shape: 'drift-lines',
      label: 'Snow terrain',
    },
    [TerrainType.Ice]: {
      shape: 'cracked-sheet',
      label: 'Ice terrain',
    },
    [TerrainType.Swamp]: {
      shape: 'reed-pools',
      label: 'Swamp terrain',
    },
    [TerrainType.HeavyIndustrial]: {
      shape: 'tanks-and-pipes',
      label: 'Heavy industrial terrain',
      body: HeavyIndustrial,
    },
  };

/** Emits one `<symbol>` per drawn feature texture. */
export function TerrainFeatureTextureDefs(): React.ReactElement {
  return (
    <>
      {TERRAIN_FEATURE_TEXTURE_TYPES.map((type) => {
        const texture = FEATURE_TEXTURES[type];
        if (!texture) return null;
        const id = featureTextureSymbolId(type);
        return (
          <symbol
            key={type}
            id={id}
            viewBox="0 0 200 200"
            data-testid={`terrain-symbol-feature-${type}`}
          >
            <SymbolBody
              clipKey={`feature-${type}`}
              shape={texture.shape}
              label={texture.label}
            >
              {texture.body?.()}
            </SymbolBody>
          </symbol>
        );
      })}
    </>
  );
}
