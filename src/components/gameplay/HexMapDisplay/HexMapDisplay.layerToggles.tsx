/**
 * The map-layer toggles of the camera toolbar: one spec per layer (testid,
 * shared-projection channel, rules surface, labels, icon, state), rendered
 * by one button so every layer shares the same quiet treatment.
 */
import React from 'react';

import type { MapLayerId } from '@/types/gameplay';

import type { MapInteractionState } from './useMapInteraction';

import {
  CoverIcon,
  ElevationIcon,
  FiringArcIcon,
  LosIcon,
  MovementIcon,
} from './HexMapDisplay.controlIcons';
import { controlButtonClass } from './HexMapDisplay.controlParts';

type OverlayToggleProjectionChannel =
  | 'movement'
  | 'terrain-elevation'
  | 'cover'
  | 'firing-arc'
  | 'line-of-sight';

type OverlayToggleRulesSurface =
  | 'movement-cost'
  | 'terrain-elevation'
  | 'cover-level'
  | 'firing-arc'
  | 'line-of-sight';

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

function formatLayerToggleLabel(
  actionLabel: string,
  visible: boolean,
  projectionChannel: OverlayToggleProjectionChannel,
  rulesSurface: OverlayToggleRulesSurface,
): string {
  return [
    actionLabel,
    visible ? 'visible' : 'hidden',
    `projection channel ${projectionChannel}`,
    `rules surface ${rulesSurface}`,
  ].join('; ');
}

interface ILayerToggleSpec {
  readonly testId: string;
  readonly layerId: MapLayerId;
  readonly channel: OverlayToggleProjectionChannel;
  readonly surface: OverlayToggleRulesSurface;
  readonly actionLabel: string;
  readonly title: string;
  /** Short name the layer-names disclosure shows beside the icon. */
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
    channel: 'movement',
    surface: 'movement-cost',
    actionLabel: 'Toggle movement cost overlay',
    title: 'Toggle movement cost overlay',
    name: 'Movement',
    Icon: MovementIcon,
    visible: (i) => i.showMovementOverlay,
    toggle: (i) => i.setShowMovementOverlay((v) => !v),
  },
  {
    testId: 'overlay-toggle-elevation',
    layerId: 'elevation',
    channel: 'terrain-elevation',
    surface: 'terrain-elevation',
    actionLabel: 'Toggle terrain elevation badges',
    title: 'Toggle terrain elevation badges',
    name: 'Elevation',
    Icon: ElevationIcon,
    visible: (i) => i.showElevationBadges,
    toggle: (i) => i.setShowElevationBadges((v) => !v),
  },
  {
    testId: 'overlay-toggle-cover',
    layerId: 'cover',
    channel: 'cover',
    surface: 'cover-level',
    actionLabel: 'Toggle cover level overlay',
    title: 'Toggle cover level overlay',
    name: 'Cover',
    Icon: CoverIcon,
    visible: (i) => i.showCoverOverlay,
    toggle: (i) => i.setShowCoverOverlay((v) => !v),
  },
  {
    testId: 'overlay-toggle-arcs',
    layerId: 'firingArcs',
    channel: 'firing-arc',
    surface: 'firing-arc',
    actionLabel: 'Toggle firing arc overlay',
    title: 'Toggle firing arc overlay',
    name: 'Firing arcs',
    Icon: FiringArcIcon,
    visible: (i) => i.showFiringArcOverlay,
    toggle: (i) => i.setShowFiringArcOverlay((v) => !v),
  },
  {
    testId: 'overlay-toggle-los',
    layerId: 'los',
    channel: 'line-of-sight',
    surface: 'line-of-sight',
    actionLabel: 'Toggle line-of-sight overlay',
    title: 'Toggle LOS overlay',
    name: 'Line of sight',
    Icon: LosIcon,
    visible: (i) => i.showLOSOverlay,
    toggle: (i) => i.setShowLOSOverlay((v) => !v),
  },
];

export function LayerToggle({
  spec,
  interaction,
  showName,
}: {
  readonly spec: ILayerToggleSpec;
  readonly interaction: MapInteractionState;
  readonly showName: boolean;
}): React.ReactElement {
  const visible = spec.visible(interaction);
  const tone = visible ? 'layer-active' : 'idle';
  const { Icon } = spec;
  return (
    <button
      type="button"
      onClick={() => spec.toggle(interaction)}
      className={controlButtonClass(
        tone,
        showName ? 'lg:col-span-2 lg:justify-start' : '',
      )}
      title={spec.title}
      aria-label={formatLayerToggleLabel(
        spec.actionLabel,
        visible,
        spec.channel,
        spec.surface,
      )}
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
  );
}
