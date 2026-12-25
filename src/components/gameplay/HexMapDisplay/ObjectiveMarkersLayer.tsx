import React from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import { isTokenVisibleToViewer } from '@/components/gameplay/fogVisibility';
import { HEX_SIZE } from '@/constants/hexMap';
import { MAP_OBJECTIVE_PAINT } from '@/constants/mapOverlays';
import { GameSide } from '@/types/gameplay';
import {
  coordToKey,
  hexDistance,
  hexesInRange,
  keyToCoord,
} from '@/utils/gameplay/hexMath';
import { gameSideToObjectiveSide } from '@/utils/gameplay/objectives';
import { CONTROL_RADIUS } from '@/utils/gameplay/objectives/battleMission';

import {
  OverlayUpright,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';
import { hexPath } from './renderHelpers';

/**
 * Per `add-scenario-objective-engine` (D6 / task 6): control-state
 * styling for objective markers. `contested` is the visually-distinct
 * style for a hex occupied by both sides; it is derived per-render
 * from token positions, never stored on the marker.
 */
interface ObjectiveMarkersLayerProps {
  /** Objective markers keyed by canonical `"q,r"` hex key. */
  readonly objectives: Readonly<Record<string, IObjectiveMarker>>;
  /** Unit tokens — used to derive the per-render contested state. */
  readonly tokens: readonly IUnitToken[];
  /** The viewer's side; drives friendly vs. enemy styling. */
  readonly friendlySide: GameSide;
  readonly radius: number;
  /** Nobody is "you": name a point's owner by side. */
  readonly spectator?: boolean;
}

/** Whose a mission's point is, in the reader's words; nothing for an unowned one. */
function objectiveOwnerLabel(
  { owningSide, holdTurnsRequired }: IObjectiveMarker,
  friendly: IObjectiveMarker['owningSide'],
  spectator: boolean | undefined,
): string | undefined {
  if (owningSide === 'neutral') return undefined;
  const whose = spectator
    ? owningSide === 'player'
      ? 'Player'
      : 'Opponent'
    : owningSide === friendly
      ? 'Your'
      : 'Enemy';
  return `${whose} ${holdTurnsRequired > 0 ? 'Base' : 'Point'}`;
}

/**
 * Read-only SVG layer that renders every scenario objective marker.
 * Rendered above the terrain overlay and below unit tokens (D6). Each
 * marker is styled by `controlSide` (neutral / friendly / enemy) or by
 * the contested state when both sides occupy the hex. Capture markers
 * show `holdProgress` toward `holdTurnsRequired`.
 *
 * The layer NEVER mutates game state — it only reads markers + token
 * positions.
 */
export function ObjectiveMarkersLayer({
  objectives,
  tokens,
  friendlySide,
  radius,
  spectator,
}: ObjectiveMarkersLayerProps): React.ReactElement {
  const friendlyObjectiveSide = gameSideToObjectiveSide(friendlySide);
  const projection = useOverlayTabletopProjection();

  return (
    <g data-testid="objective-markers-layer">
      {Object.values(objectives).map((marker) => {
        const coord = keyToCoord(marker.hexKey);
        const center = overlayHexCenter(projection, coord);

        // Contested = both sides have at least one token on the hex.
        let hasFriendly = false;
        let hasEnemy = false;
        for (const token of tokens) {
          if (
            !isTokenVisibleToViewer(token) ||
            coordToKey(token.position) !== marker.hexKey
          )
            continue;
          if (token.side === friendlySide) hasFriendly = true;
          else hasEnemy = true;
        }
        const contested = hasFriendly && hasEnemy;

        const styleKey: 'neutral' | 'friendly' | 'enemy' | 'contested' =
          contested
            ? 'contested'
            : marker.controlSide === 'neutral'
              ? 'neutral'
              : marker.controlSide === friendlyObjectiveSide
                ? 'friendly'
                : 'enemy';
        const style = MAP_OBJECTIVE_PAINT[styleKey];
        const owner = objectiveOwnerLabel(
          marker,
          friendlyObjectiveSide,
          spectator,
        );
        // A mission's point is held from the hexes around it too.
        const reach =
          marker.controlRule === 'majority'
            ? hexesInRange(coord, CONTROL_RADIUS).filter(
                (hex) => hexDistance(hex, { q: 0, r: 0 }) <= radius,
              )
            : [];

        return (
          <g
            key={`objective-${marker.id}`}
            data-testid={`objective-marker-${marker.id}`}
            data-objective-type={marker.objectiveType}
            data-control-state={styleKey}
            data-map-key={`objective-${styleKey}`}
            role={owner ? 'img' : undefined}
            aria-label={owner}
            pointerEvents="none"
          >
            {reach.map((hex) => {
              const at = overlayHexCenter(projection, hex);
              return (
                <path
                  key={`${hex.q},${hex.r}`}
                  data-testid={`objective-reach-${marker.id}`}
                  d={hexPath(at.x, at.y, HEX_SIZE * 0.92)}
                  fill={style.fill}
                  fillOpacity={0.12}
                  stroke={style.edge}
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
              );
            })}
            <circle
              cx={center.x}
              cy={center.y}
              r={HEX_SIZE * 0.55}
              fill={style.fill}
              fillOpacity={0.35}
              stroke={style.edge}
              strokeWidth={3}
            />
            <OverlayUpright projection={projection} anchor={center}>
              {({ x, y }) => (
                <>
                  <text
                    x={x}
                    y={y - HEX_SIZE * 0.1}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={HEX_SIZE * 0.4}
                    fontWeight="bold"
                    fill={style.edge}
                  >
                    {marker.objectiveType === 'breakthrough'
                      ? '⮞'
                      : marker.objectiveType === 'defend'
                        ? '⛨'
                        : '◎'}
                  </text>
                  {owner && (
                    <text
                      x={x}
                      y={y + HEX_SIZE * 0.72}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={HEX_SIZE * 0.28}
                      fontWeight="bold"
                      fill={style.edge}
                      stroke="#ffffff"
                      strokeWidth={3}
                      paintOrder="stroke"
                    >
                      {owner}
                    </text>
                  )}
                  {marker.holdTurnsRequired > 0 && (
                    <text
                      x={x}
                      y={y + HEX_SIZE * 0.32}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={HEX_SIZE * 0.28}
                      fontWeight="bold"
                      fill={style.edge}
                      data-testid={`objective-progress-${marker.id}`}
                    >
                      {marker.holdProgress}/{marker.holdTurnsRequired}
                    </text>
                  )}
                </>
              )}
            </OverlayUpright>
          </g>
        );
      })}
    </g>
  );
}
