/** The number of units in every hex that holds more than one. */
import React from 'react';

import { HEX_SIZE } from '@/constants/hexMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { hexToPixel } from './renderHelpers';
import { useHexStacks, useTabletopProjection } from './TabletopContext';

const RADIUS = 9;

export function HexStackBadges(): React.ReactElement | null {
  const projection = useTabletopProjection();
  const stacks = useHexStacks();
  if (stacks.length === 0) return null;
  return (
    <g data-testid="hex-stack-badges" pointerEvents="none" aria-hidden="true">
      {stacks.map(({ hex, unitIds }) => {
        const { x, y } = projection ? projection.center(hex) : hexToPixel(hex);
        return (
          <g
            key={coordToKey(hex)}
            data-testid={`hex-stack-${coordToKey(hex)}`}
            transform={`translate(${x} ${y})`}
          >
            <g transform={projection?.upright}>
              <g transform={`translate(0 ${-HEX_SIZE * 0.62})`}>
                <circle
                  r={RADIUS}
                  fill="var(--tactical-surface, #0f172a)"
                  stroke="var(--tactical-primary, #f8fafc)"
                  strokeWidth={1.5}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={12}
                  fontWeight={700}
                  fill="#f8fafc"
                >
                  {unitIds.length}
                </text>
              </g>
            </g>
          </g>
        );
      })}
    </g>
  );
}
