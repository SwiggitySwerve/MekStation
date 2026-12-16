/**
 * Terrain Feature Textures
 *
 * Drawn textures for terrain types that have no dedicated visual key
 * (fields, sand, mud, snow, ice, swamp, heavy industrial). Each is a
 * full-hex `<symbol>` with id `terrain-feature-<type>`, drawn over the
 * illustrated ground by `TerrainArtLayer`.
 */

import React from 'react';

import { TerrainType } from '@/types/gameplay';

import {
  ART_INK,
  ART_SHADOW,
  Ground,
  SymbolBody,
  Tuft,
} from './TerrainArtPrimitives';
import {
  TERRAIN_FEATURE_TEXTURE_TYPES,
  featureTextureSymbolId,
} from './TerrainCartography.model';

interface FeatureTexture {
  readonly shape: string;
  readonly label: string;
  readonly body: () => React.ReactElement;
}

const FIELD_ROWS = Array.from({ length: 16 }, (_, i) => i * 14 - 20);

function PlantedField(): React.ReactElement {
  return (
    <>
      <Ground fill="#a39c66" />
      <g transform="rotate(-28 100 100)">
        {FIELD_ROWS.map((y) => (
          <g key={y}>
            <line
              x1="-40"
              y1={y}
              x2="240"
              y2={y}
              stroke="#857e4d"
              strokeWidth={3.2}
            />
            <line
              x1="-40"
              y1={y + 6}
              x2="240"
              y2={y + 6}
              stroke="#b9b27c"
              strokeWidth={1.4}
            />
          </g>
        ))}
      </g>
      <line
        x1="0"
        y1="120"
        x2="200"
        y2="64"
        stroke="#7a7346"
        strokeWidth={2}
        opacity={0.7}
      />
    </>
  );
}

function Sand(): React.ReactElement {
  return (
    <>
      <Ground fill="#c2b28a" />
      <g fill="none" strokeLinecap="round">
        <path
          d="M10,70 q40,-24 90,-4 t96,-6"
          stroke="#d6c9a4"
          strokeWidth={3}
        />
        <path
          d="M10,76 q40,-24 90,-4 t96,-6"
          stroke="#a6966d"
          strokeWidth={1.4}
        />
        <path
          d="M0,128 q50,-22 100,-2 t100,-8"
          stroke="#d6c9a4"
          strokeWidth={3}
        />
        <path
          d="M0,134 q50,-22 100,-2 t100,-8"
          stroke="#a6966d"
          strokeWidth={1.4}
        />
      </g>
      <g fill="#9c8c64">
        {[
          [40, 100],
          [70, 108],
          [120, 96],
          [150, 110],
          [92, 156],
          [132, 160],
          [60, 44],
          [140, 40],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={1.3} />
        ))}
      </g>
    </>
  );
}

function Mud(): React.ReactElement {
  return (
    <>
      <Ground fill="#7d6b50" />
      <g stroke="#5e4f3a" strokeWidth={2.4} fill="none" strokeLinecap="round">
        <path d="M20,60 q60,30 160,20" />
        <path d="M24,74 q60,30 156,22" />
      </g>
      <ellipse cx="80" cy="128" rx="26" ry="12" fill="#5f6b68" />
      <ellipse cx="74" cy="124" rx="12" ry="4" fill="#8d9a96" opacity={0.7} />
      <ellipse cx="146" cy="146" rx="16" ry="8" fill="#5f6b68" />
    </>
  );
}

function Snow(): React.ReactElement {
  return (
    <>
      <Ground fill="#d9ddd6" />
      <g fill="none" strokeLinecap="round">
        <path
          d="M20,72 q40,-16 80,0 t80,0"
          stroke="#b5bec0"
          strokeWidth={2.2}
        />
        <path
          d="M30,122 q40,-16 80,0 t80,0"
          stroke="#b5bec0"
          strokeWidth={2.2}
        />
        <path d="M24,160 q30,-10 60,0" stroke="#b5bec0" strokeWidth={1.6} />
      </g>
      <g fill="#ffffff" opacity={0.7}>
        <ellipse cx="60" cy="96" rx="22" ry="6" />
        <ellipse cx="140" cy="148" rx="18" ry="5" />
      </g>
    </>
  );
}

function Ice(): React.ReactElement {
  return (
    <>
      <Ground fill="#b5c4c7" />
      <ellipse cx="100" cy="100" rx="70" ry="56" fill="#c7d4d6" opacity={0.6} />
      <g stroke="#7f949b" strokeWidth={1.2} fill="none" strokeLinejoin="round">
        <path d="M30,80 L70,92 L96,74 L132,96 L176,84" />
        <path d="M70,92 L80,130 L60,160" />
        <path d="M132,96 L140,140 L172,150" />
      </g>
      <g stroke="#f4f7f6" strokeWidth={1.6} strokeLinecap="round" opacity={0.8}>
        <line x1="52" y1="56" x2="66" y2="50" />
        <line x1="120" y1="130" x2="134" y2="124" />
      </g>
    </>
  );
}

function Swamp(): React.ReactElement {
  return (
    <>
      <Ground fill="#7a8256" />
      <ellipse cx="72" cy="86" rx="30" ry="14" fill="#56665c" />
      <ellipse cx="136" cy="132" rx="34" ry="15" fill="#56665c" />
      <ellipse cx="66" cy="82" rx="12" ry="3" fill="#8fa196" opacity={0.6} />
      {[
        [110, 70],
        [40, 128],
        [96, 150],
        [160, 92],
        [124, 108],
      ].map(([x, y]) => (
        <Tuft key={`${x}-${y}`} x={x} y={y} color="#465230" />
      ))}
    </>
  );
}

function HeavyIndustrial(): React.ReactElement {
  return (
    <>
      <Ground fill="#8e8b83" />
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
      body: PlantedField,
    },
    [TerrainType.Sand]: {
      shape: 'dune-stipple',
      label: 'Sand terrain',
      body: Sand,
    },
    [TerrainType.Mud]: {
      shape: 'rutted-puddles',
      label: 'Mud terrain',
      body: Mud,
    },
    [TerrainType.Snow]: {
      shape: 'drift-lines',
      label: 'Snow terrain',
      body: Snow,
    },
    [TerrainType.Ice]: {
      shape: 'cracked-sheet',
      label: 'Ice terrain',
      body: Ice,
    },
    [TerrainType.Swamp]: {
      shape: 'reed-pools',
      label: 'Swamp terrain',
      body: Swamp,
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
              {texture.body()}
            </SymbolBody>
          </symbol>
        );
      })}
    </>
  );
}
