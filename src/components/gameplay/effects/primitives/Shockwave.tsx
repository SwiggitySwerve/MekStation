import React from 'react';

import {
  attackAnimationStyle,
  type PointEffectProps,
  useEffectiveReducedMotion,
} from './shared';

export interface ShockwaveProps extends PointEffectProps {
  readonly radius?: number;
  readonly strokeWidth?: number;
}

export function Shockwave({
  center,
  color,
  opacity = 1,
  durationMs = 400,
  delayMs = 0,
  testId = 'attack-effect-shockwave',
  reducedMotion,
  radius = 18,
  strokeWidth = 2,
}: ShockwaveProps): React.ReactElement {
  const prefersReducedMotion = useEffectiveReducedMotion(reducedMotion);

  return (
    <g
      pointerEvents="none"
      opacity={opacity}
      transform={`translate(${center.x} ${center.y})`}
      data-testid={testId}
      data-effect="shockwave"
      data-color={color}
      data-duration-ms={durationMs}
      data-delay-ms={delayMs}
      data-stroke-width={strokeWidth}
    >
      <g
        style={attackAnimationStyle(
          prefersReducedMotion
            ? 'attack-effect-reduced-fade'
            : 'attack-effect-shockwave',
          prefersReducedMotion ? 300 : durationMs,
          delayMs,
          { transformOrigin: 'center', transformBox: 'fill-box' },
        )}
      >
        <circle
          cx={0}
          cy={0}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
        />
      </g>
    </g>
  );
}
