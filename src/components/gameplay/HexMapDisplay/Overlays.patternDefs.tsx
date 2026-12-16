import React from 'react';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay';

/** Shared SVG fill patterns for terrain and movement overlays. */
export function TerrainPatternDefs(): React.ReactElement {
  return (
    <defs>
      {/*
        Per `add-movement-phase-ui` task 3.4 / spec "Jump-range tiles
        rendered blue with pattern": landing hexes reachable via jump
        are tinted blue AND overlaid with a distinct diagonal hatch
        so the player can tell them apart from the attack-range tint
        or a selected hex at a glance. Pattern id consumed by
        `HexCell.tsx` via `url(#pattern-jump-range)`.
      */}
      <pattern
        id="pattern-jump-range"
        patternUnits="userSpaceOnUse"
        width="8"
        height="8"
        patternTransform="rotate(45)"
      >
        <rect width="8" height="8" fill="transparent" />
        <line
          x1="0"
          y1="0"
          x2="0"
          y2="8"
          stroke="#1d4ed8"
          strokeWidth="1.5"
          opacity="0.7"
        />
      </pattern>
      <pattern
        id="pattern-blocked-movement"
        patternUnits="userSpaceOnUse"
        width="8"
        height="8"
      >
        <rect width="8" height="8" fill="transparent" />
        <path
          d="M0 0 8 8 M8 0 0 8"
          stroke="#0f172a"
          strokeWidth="1.25"
          opacity="0.65"
        />
        <path
          d="M4 0v8 M0 4h8"
          stroke="#f8fafc"
          strokeWidth="0.75"
          opacity="0.55"
        />
      </pattern>
      <pattern
        id="pattern-light-woods"
        patternUnits="userSpaceOnUse"
        width="12"
        height="12"
      >
        <rect
          width="12"
          height="12"
          fill={TERRAIN_COLORS[TerrainType.LightWoods]}
        />
        <circle cx="6" cy="6" r="3" fill="#4ade80" opacity="0.6" />
        <circle cx="0" cy="0" r="2" fill="#22c55e" opacity="0.4" />
        <circle cx="12" cy="12" r="2" fill="#22c55e" opacity="0.4" />
      </pattern>

      <pattern
        id="pattern-heavy-woods"
        patternUnits="userSpaceOnUse"
        width="10"
        height="10"
      >
        <rect
          width="10"
          height="10"
          fill={TERRAIN_COLORS[TerrainType.HeavyWoods]}
        />
        <circle cx="5" cy="5" r="4" fill="#15803d" opacity="0.7" />
        <circle cx="0" cy="0" r="3" fill="#166534" opacity="0.5" />
        <circle cx="10" cy="10" r="3" fill="#166534" opacity="0.5" />
        <circle cx="10" cy="0" r="2" fill="#14532d" opacity="0.4" />
        <circle cx="0" cy="10" r="2" fill="#14532d" opacity="0.4" />
      </pattern>

      <pattern
        id="pattern-rough"
        patternUnits="userSpaceOnUse"
        width="8"
        height="8"
      >
        <rect width="8" height="8" fill={TERRAIN_COLORS[TerrainType.Rough]} />
        <circle cx="2" cy="2" r="1.5" fill="#a8a29e" />
        <circle cx="6" cy="5" r="1" fill="#78716c" />
        <circle cx="4" cy="7" r="0.8" fill="#a8a29e" />
      </pattern>

      <pattern
        id="pattern-rubble"
        patternUnits="userSpaceOnUse"
        width="10"
        height="10"
      >
        <rect
          width="10"
          height="10"
          fill={TERRAIN_COLORS[TerrainType.Rubble]}
        />
        <polygon points="2,3 4,1 5,4" fill="#78716c" />
        <polygon points="6,7 8,5 9,8" fill="#57534e" />
        <polygon points="1,8 3,6 4,9" fill="#78716c" />
        <rect
          x="5"
          y="2"
          width="2"
          height="1.5"
          fill="#57534e"
          transform="rotate(15 6 2.75)"
        />
      </pattern>

      <pattern
        id="pattern-building"
        patternUnits="userSpaceOnUse"
        width="10"
        height="10"
      >
        <rect
          width="10"
          height="10"
          fill={TERRAIN_COLORS[TerrainType.Building]}
        />
        <line x1="0" y1="5" x2="10" y2="5" stroke="#57534e" strokeWidth="0.5" />
        <line x1="5" y1="0" x2="5" y2="10" stroke="#57534e" strokeWidth="0.5" />
        <rect x="1" y="1" width="3" height="3" fill="#44403c" opacity="0.3" />
        <rect x="6" y="6" width="3" height="3" fill="#44403c" opacity="0.3" />
      </pattern>
    </defs>
  );
}
