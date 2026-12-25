import type { IsometricElevationStackMetrics } from './HexCell.isometricStack';
import type { SvgDataAttributes } from './HexCell.overlayAttributes';

export interface ElevationStackAttributeOptions {
  readonly elevationStackMetrics: IsometricElevationStackMetrics;
}

export function buildElevationStackAttributes({
  elevationStackMetrics,
}: ElevationStackAttributeOptions): SvgDataAttributes {
  return {
    'data-elevation-layers':
      elevationStackMetrics.renderedLayerCount || undefined,
    'data-elevation-effective-height':
      elevationStackMetrics.effectiveHeight || undefined,
    'data-elevation-rendered-layers':
      elevationStackMetrics.renderedLayerCount || undefined,
    'data-elevation-stack-capped': elevationStackMetrics.capped
      ? 'true'
      : undefined,
    'data-elevation-stack-overflow': elevationStackMetrics.capped
      ? elevationStackMetrics.overflowLayerCount
      : undefined,
  };
}
