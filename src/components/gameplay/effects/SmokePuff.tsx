import React, { useMemo } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';

import motion from './boardMotion.module.css';
import {
  destroyedLocationsFromEvent,
  effectAnchorForLocation,
  effectLocationLabel,
  isLocationDestroyedEvent,
  normalizeDamageLocation,
  toDomToken,
  uniqueEffectLocations,
  type EffectLocation,
  type SmokeLocation,
} from './damageEffectHelpers';
import { MotionClip } from './MotionClip';

/** Holds both circles of a puff while they rise. */
const PUFF_BOX = { x: -12, y: -21, width: 26, height: 34 };

export interface SmokePuffProps {
  readonly unitId: string;
  readonly location?: string;
  readonly events?: readonly IGameEvent[];
  readonly x?: number;
  readonly y?: number;
  readonly variant?: 'live' | 'wreck';
  readonly prefersReducedMotion?: boolean;
}

export function SmokePuff({
  unitId,
  location,
  events,
  x = 0,
  y = 0,
  variant = 'live',
  prefersReducedMotion,
}: SmokePuffProps): React.ReactElement | null {
  const systemPrefersReducedMotion = usePrefersReducedMotion();
  const reducedMotion = prefersReducedMotion ?? systemPrefersReducedMotion;
  const smokeLocations = useMemo(
    () => resolveSmokeLocations(unitId, location, events, variant),
    [events, location, unitId, variant],
  );

  if (smokeLocations.length === 0) return null;

  return (
    <>
      {smokeLocations.map((smokeLocation) => (
        <SmokePuffVisual
          key={`${unitId}-${smokeLocation}`}
          unitId={unitId}
          smokeLocation={smokeLocation}
          x={x}
          y={y}
          variant={variant}
          reducedMotion={reducedMotion}
        />
      ))}
    </>
  );
}

function SmokePuffVisual({
  unitId,
  smokeLocation,
  x,
  y,
  variant,
  reducedMotion,
}: {
  readonly unitId: string;
  readonly smokeLocation: SmokeLocation;
  readonly x: number;
  readonly y: number;
  readonly variant: 'live' | 'wreck';
  readonly reducedMotion: boolean;
}): React.ReactElement {
  const anchor = effectAnchorForLocation(smokeLocation);
  const label = effectLocationLabel(smokeLocation);
  const unitToken = toDomToken(unitId);
  const locationToken = toDomToken(smokeLocation);
  const titleId = `smoke-title-${unitToken}-${locationToken}`;
  const scale = variant === 'wreck' ? 0.72 : 1;
  const opacity = variant === 'wreck' ? 0.42 : 0.72;

  return (
    <g
      data-testid={
        variant === 'wreck'
          ? `wreck-smoke-${unitToken}`
          : `smoke-puff-${unitToken}-${smokeLocation}`
      }
      data-location={smokeLocation}
      data-variant={variant}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      role="img"
      aria-labelledby={titleId}
      pointerEvents="none"
      transform={`translate(${x + anchor.x}, ${y + anchor.y}) scale(${scale})`}
    >
      <title id={titleId}>
        {variant === 'wreck'
          ? `Wreck smoke from ${unitId}`
          : `Smoke venting from ${label} on ${unitId}`}
      </title>
      <g opacity={opacity}>
        <MotionClip
          {...PUFF_BOX}
          motion={reducedMotion ? undefined : motion.smokeLow}
        >
          <circle
            cx={-5}
            cy={2}
            r={6}
            fill="#9ca3af"
            opacity={reducedMotion ? 0.58 : undefined}
          />
        </MotionClip>
        <MotionClip
          {...PUFF_BOX}
          motion={reducedMotion ? undefined : motion.smokeHigh}
        >
          <circle
            cx={5}
            cy={-2}
            r={8}
            fill="#6b7280"
            opacity={reducedMotion ? 0.42 : undefined}
          />
        </MotionClip>
      </g>
    </g>
  );
}

function resolveSmokeLocations(
  unitId: string,
  location: string | undefined,
  events: readonly IGameEvent[] | undefined,
  variant: 'live' | 'wreck',
): readonly SmokeLocation[] {
  if (variant === 'wreck') return ['wreck'];
  if (location) return [normalizeDamageLocation(location)];
  if (!events) return [];

  const locations: EffectLocation[] = [];
  for (const event of events) {
    if (!isLocationDestroyedEvent(event)) continue;
    if (event.payload.unitId !== unitId) continue;
    locations.push(...destroyedLocationsFromEvent(event.payload));
  }
  return uniqueEffectLocations(locations);
}
