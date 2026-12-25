import React, { useMemo } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';

import motion from './boardMotion.module.css';
import {
  effectAnchorForLocation,
  isEngineCriticalEvent,
  toDomToken,
} from './damageEffectHelpers';

const FLAME_PATH = 'M 0 -18 C 10 -8 12 4 0 16 C -12 5 -9 -8 0 -18 Z';

export interface EngineFireProps {
  readonly unitId: string;
  readonly events?: readonly IGameEvent[];
  readonly engineCritCount?: number;
  readonly x?: number;
  readonly y?: number;
  readonly prefersReducedMotion?: boolean;
}

export function EngineFire({
  unitId,
  events,
  engineCritCount,
  x = 0,
  y = 0,
  prefersReducedMotion,
}: EngineFireProps): React.ReactElement | null {
  const systemPrefersReducedMotion = usePrefersReducedMotion();
  const reducedMotion = prefersReducedMotion ?? systemPrefersReducedMotion;
  const projectedCritCount = useMemo(
    () => engineCritCount ?? countEngineCrits(unitId, events),
    [engineCritCount, events, unitId],
  );

  if (projectedCritCount <= 0) return null;

  const intensity = Math.min(3, projectedCritCount);
  const scale = 0.78 + intensity * 0.2;
  const anchor = effectAnchorForLocation('centerTorso');
  const unitToken = toDomToken(unitId);
  const titleId = `engine-fire-title-${unitToken}`;

  return (
    <g
      data-testid={`engine-fire-${unitToken}`}
      data-intensity={intensity}
      data-engine-crit-count={projectedCritCount}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      role="img"
      aria-labelledby={titleId}
      pointerEvents="none"
      transform={`translate(${x + anchor.x}, ${y + anchor.y}) scale(${scale})`}
    >
      <title id={titleId}>
        {`Engine fire on ${unitId}, intensity ${intensity}`}
      </title>
      <g opacity={0.95}>
        <path d={FLAME_PATH} fill="#f97316" />
        {!reducedMotion && (
          <>
            <path
              d={FLAME_PATH}
              fill="#facc15"
              opacity={0}
              className={motion.fireYellow}
            />
            <path
              d={FLAME_PATH}
              fill="#ef4444"
              opacity={0}
              className={motion.fireRed}
            />
          </>
        )}
      </g>
      <path
        d="M 0 -8 C 5 -2 5 6 0 12 C -5 6 -4 -2 0 -8 Z"
        fill="#fef3c7"
        opacity={0.86}
      />
    </g>
  );
}

function countEngineCrits(
  unitId: string,
  events: readonly IGameEvent[] | undefined,
): number {
  if (!events) return 0;

  let count = 0;
  for (const event of events) {
    if (!isEngineCriticalEvent(event)) continue;
    if (event.payload.unitId === unitId) count += 1;
  }
  return count;
}
