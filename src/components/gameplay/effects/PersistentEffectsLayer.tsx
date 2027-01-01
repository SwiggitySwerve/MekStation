import React, { useMemo } from 'react';

import type { IGameEvent, IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { isTokenVisibleToViewer } from '@/components/gameplay/fogVisibility';
import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import {
  FlatUpright,
  useTabletopProjection,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { TokenUnitType } from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';

import {
  destroyedLocationsFromArmorState,
  destroyedLocationsFromEvent,
  effectAnchorForLocation,
  isEngineCriticalEvent,
  isLocationDestroyedEvent,
  isUnitDestroyedEvent,
  toDomToken,
  uniqueEffectLocations,
  type EffectLocation,
} from './damageEffectHelpers';
import { DebrisCloud } from './DebrisCloud';
import { EngineFire } from './EngineFire';
import { useEffectiveReducedMotion } from './primitives/shared';
import { SmokePuff } from './SmokePuff';

export interface PersistentEffectsLayerProps {
  readonly tokens: readonly IUnitToken[];
  readonly events?: readonly IGameEvent[];
  readonly prefersReducedMotion?: boolean;
  /** Keep the figures over debris. The isometric scene paints its own units. */
  readonly units?: (
    wreckage: React.ReactElement | null,
    wreckIds: ReadonlySet<string>,
  ) => React.ReactNode;
  /** Shot traces paint above debris and below isolated wreck labels. */
  readonly children?: React.ReactNode;
}

interface UnitPersistentEffectState {
  readonly token: IUnitToken;
  readonly x: number;
  readonly y: number;
  readonly destroyed: boolean;
  readonly smokeLocations: readonly EffectLocation[];
  readonly engineCritCount: number;
}

export function PersistentEffectsLayer({
  tokens,
  events = [],
  prefersReducedMotion,
  units,
  children,
}: PersistentEffectsLayerProps): React.ReactElement | null {
  const reducedMotion = useEffectiveReducedMotion(prefersReducedMotion);
  // Tabletop effects sit on the lifted centre; legacy modes keep hexToPixel.
  const hexCenter = useTabletopProjection()?.center;
  const effectStates = useMemo(
    () => projectPersistentEffects(tokens, events, hexCenter),
    [events, hexCenter, tokens],
  );

  const wrecks = effectStates.filter((state) => state.destroyed);
  const wreckIds = new Set(wrecks.map(({ token }) => token.unitId));
  // At tabletop angles an adjacent miniature can stand over this hex.
  // Its silhouette and its hit area must win over the whole wreck.
  const clearance = hexCenter ? 1 : 0;
  const underUnits = new Set(
    wrecks.filter((state) =>
      tokens.some(
        (other) =>
          isTokenVisibleToViewer(other) &&
          !wreckIds.has(other.unitId) &&
          hexDistance(other.position, state.token.position) <= clearance,
      ),
    ),
  );

  const wreckage =
    effectStates.length > 0 ? (
      <g
        key="wreckage"
        data-testid="persistent-effects-layer"
        pointerEvents="none"
      >
        {wrecks.map((state) => (
          <FlatUpright key={state.token.unitId} x={state.x} y={state.y}>
            <WreckMarker token={state.token} x={state.x} y={state.y} />
            <SmokePuff
              unitId={state.token.unitId}
              variant="wreck"
              x={state.x}
              y={state.y}
              prefersReducedMotion={reducedMotion}
            />
            <DebrisCloud
              unitId={state.token.unitId}
              events={events}
              x={state.x}
              y={state.y}
              prefersReducedMotion={reducedMotion}
            />
            {underUnits.has(state) && <WreckBadge {...state} />}
          </FlatUpright>
        ))}
      </g>
    ) : null;
  return (
    <>
      {units ? units(wreckage, wreckIds) : wreckage}
      {effectStates.map(
        (state) =>
          !state.destroyed && (
            <FlatUpright key={state.token.unitId} x={state.x} y={state.y}>
              {state.smokeLocations.map((location) => (
                <SmokePuff
                  key={`${state.token.unitId}-${location}`}
                  unitId={state.token.unitId}
                  location={location}
                  x={state.x}
                  y={state.y}
                  prefersReducedMotion={reducedMotion}
                />
              ))}
              <EngineFire
                unitId={state.token.unitId}
                engineCritCount={state.engineCritCount}
                x={state.x}
                y={state.y}
                prefersReducedMotion={reducedMotion}
              />
            </FlatUpright>
          ),
      )}
      {children}
      {wrecks.map(
        (state) =>
          !underUnits.has(state) && (
            <FlatUpright key={state.token.unitId} x={state.x} y={state.y}>
              <WreckBadge {...state} />
            </FlatUpright>
          ),
      )}
    </>
  );
}

function projectPersistentEffects(
  tokens: readonly IUnitToken[],
  events: readonly IGameEvent[],
  hexCenter: (hex: IHexCoordinate) => { x: number; y: number } = hexToPixel,
): readonly UnitPersistentEffectState[] {
  const destroyedUnitIds = new Set<string>();
  const smokeLocationsByUnit = new Map<string, EffectLocation[]>();
  const engineCritCountsByUnit = new Map<string, number>();

  for (const event of events) {
    if (isUnitDestroyedEvent(event)) {
      destroyedUnitIds.add(event.payload.unitId);
      continue;
    }

    if (isLocationDestroyedEvent(event)) {
      const existing = smokeLocationsByUnit.get(event.payload.unitId) ?? [];
      smokeLocationsByUnit.set(event.payload.unitId, [
        ...existing,
        ...destroyedLocationsFromEvent(event.payload),
      ]);
      continue;
    }

    if (isEngineCriticalEvent(event)) {
      engineCritCountsByUnit.set(
        event.payload.unitId,
        (engineCritCountsByUnit.get(event.payload.unitId) ?? 0) + 1,
      );
    }
  }

  // Fog: these effects sit at the live hex, so an unseen unit gets none. Its
  // token still shows the destroyed cross at its last-known hex.
  return tokens
    .filter(isTokenVisibleToViewer)
    .map((token) => {
      const { x, y } = hexCenter(token.position);
      const destroyed = token.isDestroyed || destroyedUnitIds.has(token.unitId);
      // Only 'Mech armor adds smoke from earlier structure damage.
      const armorPipState =
        token.unitType === TokenUnitType.Mech ? token.armorPipState : undefined;
      const smokeLocations = destroyed
        ? []
        : uniqueEffectLocations([
            ...destroyedLocationsFromArmorState(armorPipState),
            ...(smokeLocationsByUnit.get(token.unitId) ?? []),
          ]);
      const engineCritCount = destroyed
        ? 0
        : (engineCritCountsByUnit.get(token.unitId) ?? 0);

      return {
        token,
        x,
        y,
        destroyed,
        smokeLocations,
        engineCritCount,
      };
    })
    .filter(
      (state) =>
        state.destroyed ||
        state.smokeLocations.length > 0 ||
        state.engineCritCount > 0,
    );
}

function WreckMarker({
  token,
  x,
  y,
}: {
  readonly token: IUnitToken;
  readonly x: number;
  readonly y: number;
}): React.ReactElement {
  const unitToken = toDomToken(token.unitId);
  const archetype = resolveWreckArchetype(token);

  return (
    <g
      data-testid={`wreck-marker-${unitToken}`}
      data-archetype={archetype}
      transform={`translate(${x}, ${y})`}
      pointerEvents="none"
      role="img"
      aria-label={`${token.name} wreck`}
    >
      <path
        data-testid={`wreck-silhouette-${unitToken}`}
        d={wreckPathForArchetype(archetype)}
        fill="#4b5563"
        stroke="#111827"
        strokeWidth={2}
        opacity={0.5}
      />
    </g>
  );
}

function WreckBadge({
  token,
  x,
  y,
}: UnitPersistentEffectState): React.ReactElement {
  const unitToken = toDomToken(token.unitId);
  const wreckAnchor = effectAnchorForLocation('wreck');
  return (
    <g
      aria-hidden="true"
      pointerEvents="none"
      transform={`translate(${x}, ${y})`}
    >
      <rect
        data-testid={`wreck-badge-backing-${unitToken}`}
        x={wreckAnchor.x - 21}
        y={wreckAnchor.y - 3}
        width={42}
        height={13}
        rx={3}
        fill="#111827"
        fillOpacity={0.94}
      />
      <text
        data-testid={`wreck-badge-${unitToken}`}
        x={wreckAnchor.x}
        y={wreckAnchor.y + 7}
        textAnchor="middle"
        fontSize={9}
        fontWeight="bold"
        fill="#ffffff"
        stroke="#111827"
        strokeWidth={0.8}
        paintOrder="stroke fill"
        pointerEvents="none"
      >
        WRECK
      </text>
    </g>
  );
}

type WreckArchetype = 'humanoid' | 'quad' | 'lam';

function resolveWreckArchetype(token: IUnitToken): WreckArchetype {
  // chassisArchetype / isQuad / isLAM live on the Mech variant only.
  // Non-mech wrecks fall back to the humanoid silhouette.
  if (token.unitType !== TokenUnitType.Mech) return 'humanoid';
  if (token.chassisArchetype) return token.chassisArchetype;
  if (token.isQuad) return 'quad';
  if (token.isLAM) return 'lam';
  return 'humanoid';
}

function wreckPathForArchetype(archetype: WreckArchetype): string {
  switch (archetype) {
    case 'quad':
      return 'M -28 -8 L -12 -18 L 10 -16 L 28 -6 L 20 10 L 8 18 L -10 16 L -24 8 Z';
    case 'lam':
      return 'M -30 -6 L -12 -22 L 0 -12 L 13 -23 L 31 -5 L 13 16 L -2 12 L -17 17 Z';
    case 'humanoid':
    default:
      return 'M -24 -10 L -10 -24 L 6 -18 L 21 -8 L 18 14 L 2 22 L -18 16 Z';
  }
}
