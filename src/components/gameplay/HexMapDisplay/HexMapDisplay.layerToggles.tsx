/**
 * The map-layer toggles of the camera toolbar: one spec per layer (testid,
 * shared-projection channel, rules surface, labels, icon, state), rendered
 * by one button so every layer shares the same quiet treatment.
 */
import React from 'react';

import type { MapLayerId } from '@/types/gameplay';

import type { IOverlayLayerAvailability } from './HexMapDisplay.optionalLayers';
import type { MapInteractionState } from './useMapInteraction';

import { COVER_LAYER_GUIDE } from './coverLayerGuide';
import {
  CoverIcon,
  ElevationIcon,
  FiringArcIcon,
  LosIcon,
  MovementIcon,
  ObjectivesIcon,
  SensorsIcon,
} from './HexMapDisplay.controlIcons';
import { controlButtonClass } from './HexMapDisplay.controlParts';

export type { IOverlayLayerAvailability } from './HexMapDisplay.optionalLayers';

type OverlayToggleProjectionChannel =
  | 'movement'
  | 'terrain-elevation'
  | 'cover'
  | 'firing-arc'
  | 'line-of-sight'
  | 'objectives'
  | 'sensors';

type OverlayToggleRulesSurface =
  | 'movement-cost'
  | 'terrain-elevation'
  | 'cover-level'
  | 'firing-arc'
  | 'line-of-sight'
  | 'objective-control'
  | 'sensor-range';

function layerToggleProjectionAttributes(
  interaction: MapInteractionState,
  id: MapLayerId,
  projectionChannel: OverlayToggleProjectionChannel,
  rulesSurface: OverlayToggleRulesSurface,
): {
  readonly 'data-map-layer-id': MapLayerId;
  readonly 'data-map-layer-visible': 'true' | 'false';
  readonly 'data-map-layer-locked': 'true' | 'false';
  readonly 'data-map-layer-intensity': number;
  readonly 'data-map-layer-projection-source': 'shared-tactical-map-projection';
  readonly 'data-map-layer-projection-channel': OverlayToggleProjectionChannel;
  readonly 'data-map-layer-rules-surface': OverlayToggleRulesSurface;
} {
  const layer = interaction.layerState[id];
  return {
    'data-map-layer-id': layer.id,
    'data-map-layer-visible': layer.visible ? 'true' : 'false',
    'data-map-layer-locked': layer.locked ? 'true' : 'false',
    'data-map-layer-intensity': layer.intensity,
    'data-map-layer-projection-source': 'shared-tactical-map-projection',
    'data-map-layer-projection-channel': projectionChannel,
    'data-map-layer-rules-surface': rulesSurface,
  };
}

export interface ILayerToggleSpec {
  readonly testId: string;
  readonly layerId: MapLayerId;
  readonly group: 'Terrain' | 'Targeting';
  readonly channel: OverlayToggleProjectionChannel;
  readonly surface: OverlayToggleRulesSurface;
  /** Hover tooltip: what the layer shows, in a few words. */
  readonly title: string;
  /**
   * Accessible description (and the fuller hint behind the tooltip): what
   * the layer marks and how to read or use it, in one or two sentences.
   */
  readonly description: string;
  /**
   * Short name the layer-names disclosure shows beside the icon, and the
   * accessible name whether the label is shown or hidden.
   */
  readonly name: string;
  readonly Icon: () => React.ReactElement;
  readonly visible: (interaction: MapInteractionState) => boolean;
  readonly toggle: (interaction: MapInteractionState) => void;
}

/** The map layers, in toolbar order: one row per layer, no per-layer hue. */
export const LAYER_TOGGLES: readonly ILayerToggleSpec[] = [
  {
    testId: 'overlay-toggle-movement',
    layerId: 'movement',
    group: 'Terrain',
    channel: 'movement',
    surface: 'movement-cost',
    title: 'Extra terrain MP',
    description:
      'Shows extra MP to enter terrain above the normal cost. Plan a move to see the total MP for the route.',
    name: 'Movement',
    Icon: MovementIcon,
    visible: (i) => i.showMovementOverlay,
    toggle: (i) => i.setShowMovementOverlay((v) => !v),
  },
  {
    testId: 'overlay-toggle-elevation',
    layerId: 'elevation',
    group: 'Terrain',
    channel: 'terrain-elevation',
    surface: 'terrain-elevation',
    title: 'Elevation change',
    description:
      'Zoom in to see climbs and drops from the selected unit’s elevation. With no selection, heights are relative to level zero.',
    name: 'Elevation',
    Icon: ElevationIcon,
    visible: (i) => i.showElevationBadges,
    toggle: (i) => i.setShowElevationBadges((v) => !v),
  },
  {
    testId: 'overlay-toggle-cover',
    layerId: 'cover',
    group: 'Terrain',
    channel: 'cover',
    surface: 'cover-level',
    title: 'Cover from terrain',
    description: COVER_LAYER_GUIDE,
    name: 'Cover',
    Icon: CoverIcon,
    visible: (i) => i.showCoverOverlay,
    toggle: (i) => i.setShowCoverOverlay((v) => !v),
  },
  {
    testId: 'overlay-toggle-arcs',
    layerId: 'firingArcs',
    group: 'Targeting',
    channel: 'firing-arc',
    surface: 'firing-arc',
    title: 'Facing arcs',
    description:
      "Shows the selected friendly unit's front, side and rear arcs. A separate range check determines which weapons can fire.",
    name: 'Firing arcs',
    Icon: FiringArcIcon,
    visible: (i) => i.showFiringArcOverlay,
    toggle: (i) => i.setShowFiringArcOverlay((v) => !v),
  },
  {
    testId: 'overlay-toggle-los',
    layerId: 'los',
    group: 'Targeting',
    channel: 'line-of-sight',
    surface: 'line-of-sight',
    title: 'Line of sight',
    description:
      'While moving, yellow shows sight from your planned hex. Dots mean partial sight. When shooting, hover or tap to check a blocked line.',
    name: 'Line of sight',
    Icon: LosIcon,
    visible: (i) => i.showLOSOverlay,
    toggle: (i) => i.setShowLOSOverlay((v) => !v),
  },
];

/** Layers offered only when the board has their content, after LOS. */
const OBJECTIVES_TOGGLE: ILayerToggleSpec = {
  testId: 'overlay-toggle-objectives',
  layerId: 'objectives',
  group: 'Targeting',
  channel: 'objectives',
  surface: 'objective-control',
  title: 'Objective markers',
  description: 'Shows objective hexes and which side controls each one.',
  name: 'Objectives',
  Icon: ObjectivesIcon,
  visible: (i) => i.layerState.objectives.visible,
  toggle: (i) => i.setLayerVisibility('objectives', (v) => !v),
};

const SENSORS_TOGGLE: ILayerToggleSpec = {
  testId: 'overlay-toggle-sensors',
  layerId: 'sensors',
  group: 'Targeting',
  channel: 'sensors',
  surface: 'sensor-range',
  title: 'Sensor ranges',
  description: "Rings show how far each visible unit's sensors reach.",
  name: 'Sensors',
  Icon: SensorsIcon,
  visible: (i) => i.layerState.sensors.visible,
  toggle: (i) => i.setLayerVisibility('sensors', (v) => !v),
};

const NO_OPTIONAL_LAYERS: IOverlayLayerAvailability = {
  objectives: false,
  sensors: false,
};

/**
 * The toggles to show: the five rules overlays always, then Objectives and
 * Sensors only when `availability` says the board has that content.
 * `interaction` is part of the signature so callers pass one source of
 * truth; the specs read it when rendered and toggled.
 */
export function availableLayerToggles(
  _interaction: MapInteractionState,
  availability: IOverlayLayerAvailability = NO_OPTIONAL_LAYERS,
): readonly ILayerToggleSpec[] {
  if (!availability.objectives && !availability.sensors) return LAYER_TOGGLES;
  return [
    ...LAYER_TOGGLES,
    ...(availability.objectives ? [OBJECTIVES_TOGGLE] : []),
    ...(availability.sensors ? [SENSORS_TOGGLE] : []),
  ];
}

export function LayerToggle({
  spec,
  interaction,
  showName,
}: {
  readonly spec: ILayerToggleSpec;
  readonly interaction: MapInteractionState;
  readonly showName: boolean;
}): React.ReactElement {
  const descriptionId = React.useId();
  const visible = spec.visible(interaction);
  const tone = visible ? 'layer-active' : 'idle';
  const { Icon } = spec;
  return (
    <>
      <button
        type="button"
        onClick={() => spec.toggle(interaction)}
        className={controlButtonClass(
          tone,
          showName ? 'lg:col-span-2 lg:justify-start' : '',
        )}
        title={spec.title}
        aria-label={spec.name}
        aria-describedby={descriptionId}
        aria-pressed={visible}
        data-testid={spec.testId}
        data-control-tone={tone}
        {...layerToggleProjectionAttributes(
          interaction,
          spec.layerId,
          spec.channel,
          spec.surface,
        )}
      >
        <Icon />
        {showName && (
          <span className="whitespace-nowrap" aria-hidden="true">
            {spec.name}
          </span>
        )}
      </button>
      {/* Outside the button so it adds no text to the icon-only control;
        `hidden` keeps it out of the toolbar grid. */}
      <span id={descriptionId} hidden>
        {spec.description}
      </span>
    </>
  );
}
