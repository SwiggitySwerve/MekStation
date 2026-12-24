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
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import {
  isSensorRingDisplayable,
  ObjectiveMarkersLayer,
  SensorRingsLayer,
} from './HexMapDisplay.layers';
import { MapFireLayer } from './MapFireLayer';
import { MapMinesLayer } from './MapMinesLayer';
import { MapPinsLayer } from './MapPins';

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
): IOverlayLayerAvailability {
  return {
    objectives: hasObjectiveMarkers(objectives),
    sensors: tokens.some(isSensorRingDisplayable),
  };
}

export function useLayerAvailability(
  objectives: ObjectiveMarkers | undefined,
  tokens: readonly IUnitToken[],
): IOverlayLayerAvailability {
  return React.useMemo(
    () => overlayLayerAvailability(objectives, tokens),
    [objectives, tokens],
  );
}

/** Objective markers and sensor rings, each gated by its layer, then mines and pins. */
export function OptionalLayers({
  layerState,
  objectives,
  tokens,
  orderedTokens,
  friendlySide,
  minefields,
  hexTerrain,
}: {
  readonly layerState: IMapLayerStateById;
  readonly objectives: ObjectiveMarkers | undefined;
  readonly tokens: readonly IUnitToken[];
  readonly orderedTokens: readonly IUnitToken[];
  readonly friendlySide: GameSide;
  readonly minefields: IGameState['minefields'];
  readonly hexTerrain: readonly IHexTerrain[] | undefined;
}): React.ReactElement {
  return (
    <>
      {hasObjectiveMarkers(objectives) && layerState.objectives.visible && (
        <ObjectiveMarkersLayer
          objectives={objectives}
          tokens={tokens}
          friendlySide={friendlySide}
        />
      )}
      {layerState.sensors.visible && (
        <SensorRingsLayer orderedTokens={orderedTokens} />
      )}
      <MapFireLayer hexTerrain={hexTerrain} />
      <MapMinesLayer minefields={minefields} />
      <MapPinsLayer />
    </>
  );
}
