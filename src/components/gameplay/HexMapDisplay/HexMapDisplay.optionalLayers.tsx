/**
 * The optional map layers, Objectives and Sensors: whether the board has
 * content for them (so the layer toolbar offers their toggle only then),
 * and their renderers, drawn only while their layer is visible.
 *
 * Sensors fail closed under fog: the toggle uses the renderer's own
 * predicate (`isSensorRingDisplayable`), so a ring counts only when
 * `SensorRingsLayer` would draw it at a hex the viewer knows.
 */
import React from 'react';

import type {
  GameSide,
  IGameState,
  IHexTerrain,
  IMapLayerStateById,
  IUnitToken,
} from '@/types/gameplay';
import type { IBattleMission } from '@/types/scenario/BattleMission';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import {
  isSensorRingDisplayable,
  SensorRingsLayer,
} from './HexMapDisplay.layers';
import { MapFireLayer } from './MapFireLayer';
import { MapMinesLayer } from './MapMinesLayer';
import { MapPinsLayer } from './MapPins';
import { MapTunnelsLayer } from './MapTunnels';
import { MissionExitLayer } from './MissionExitLayer';
import { ObjectiveMarkersLayer } from './ObjectiveMarkersLayer';

type ObjectiveMarkers = Readonly<Record<string, IObjectiveMarker>>;

export interface IOverlayLayerAvailability {
  readonly objectives: boolean;
  readonly sensors: boolean;
}

function hasObjectiveMarkers(
  objectives: ObjectiveMarkers | undefined,
): objectives is ObjectiveMarkers {
  return objectives != null && Object.keys(objectives).length > 0;
}

export function overlayLayerAvailability(
  objectives: ObjectiveMarkers | undefined,
  tokens: readonly IUnitToken[],
  mission?: IBattleMission,
): IOverlayLayerAvailability {
  return {
    objectives: hasObjectiveMarkers(objectives) || !!mission?.exit,
    sensors: tokens.some(isSensorRingDisplayable),
  };
}

export function useLayerAvailability(
  objectives: ObjectiveMarkers | undefined,
  tokens: readonly IUnitToken[],
  mission?: IBattleMission,
): IOverlayLayerAvailability {
  return React.useMemo(
    () => overlayLayerAvailability(objectives, tokens, mission),
    [objectives, tokens, mission],
  );
}

/**
 * Objective markers and sensor rings, each gated by its layer, then mines,
 * tunnels and pins. `orbit`: for the 3D view, which draws pins itself and has no
 * sensor rings.
 */
export function OptionalLayers({
  layerState,
  objectives,
  tokens,
  orderedTokens,
  friendlySide,
  minefields,
  mission,
  size,
  spectator,
  hexTerrain,
  orbit = false,
}: {
  readonly orbit?: boolean;
  readonly layerState: IMapLayerStateById;
  readonly objectives: ObjectiveMarkers | undefined;
  readonly tokens: readonly IUnitToken[];
  readonly orderedTokens: readonly IUnitToken[];
  readonly friendlySide: GameSide;
  readonly minefields: IGameState['minefields'];
  readonly mission: IBattleMission | undefined;
  readonly size: IBoardSize;
  readonly spectator?: boolean;
  readonly hexTerrain: readonly IHexTerrain[] | undefined;
}): React.ReactElement {
  return (
    <>
      {mission?.exit && layerState.objectives.visible && (
        <MissionExitLayer edge={mission.exit.edge} size={size} />
      )}
      {hasObjectiveMarkers(objectives) && layerState.objectives.visible && (
        <ObjectiveMarkersLayer
          objectives={objectives}
          tokens={tokens}
          friendlySide={friendlySide}
          size={size}
          spectator={spectator}
        />
      )}
      {layerState.sensors.visible && !orbit && (
        <SensorRingsLayer orderedTokens={orderedTokens} />
      )}
      <MapFireLayer hexTerrain={hexTerrain} />
      <MapMinesLayer
        minefields={minefields}
        side={spectator ? undefined : friendlySide}
      />
      <MapTunnelsLayer hexTerrain={hexTerrain} />
      {!orbit && <MapPinsLayer />}
    </>
  );
}
