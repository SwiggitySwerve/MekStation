/**
 * useResolvedLayout Hook
 *
 * React hook for accessing resolved layout configurations.
 * Handles memoization and provides easy access to layout positions.
 */

import { useMemo } from 'react';

import type { MechConfigType } from '@/types/construction/MechConfigType';

import { MechLocation } from '@/types/construction';
import { logger } from '@/utils/logger';

import { resolveLayout } from './LayoutEngine';
import {
  GEOMETRIC_BIPED_LAYOUT,
  REALISTIC_BIPED_LAYOUT,
  BATTLEMECH_BIPED_LAYOUT,
  GEOMETRIC_QUAD_LAYOUT,
  BATTLEMECH_QUAD_LAYOUT,
  GEOMETRIC_TRIPOD_LAYOUT,
  BATTLEMECH_TRIPOD_LAYOUT,
  GEOMETRIC_LAM_LAYOUT,
  BATTLEMECH_LAM_LAYOUT,
  GEOMETRIC_QUADVEE_LAYOUT,
  BATTLEMECH_QUADVEE_LAYOUT,
} from './layouts';
import {
  LayoutResolveOptions,
  MechLayoutConfig,
  ResolvedLayout,
  ResolvedPosition,
} from './LayoutTypes';

// ============================================================================
// Layout Registry
// ============================================================================

/**
 * All available layout configurations
 */
const LAYOUT_REGISTRY: Map<string, MechLayoutConfig> = new Map([
  // Biped layouts
  ['geometric-biped', GEOMETRIC_BIPED_LAYOUT],
  ['realistic-biped', REALISTIC_BIPED_LAYOUT],
  ['battlemech-biped', BATTLEMECH_BIPED_LAYOUT],
  // Quad layouts
  ['geometric-quad', GEOMETRIC_QUAD_LAYOUT],
  ['battlemech-quad', BATTLEMECH_QUAD_LAYOUT],
  // Tripod layouts
  ['geometric-tripod', GEOMETRIC_TRIPOD_LAYOUT],
  ['battlemech-tripod', BATTLEMECH_TRIPOD_LAYOUT],
  // LAM layouts
  ['geometric-lam', GEOMETRIC_LAM_LAYOUT],
  ['battlemech-lam', BATTLEMECH_LAM_LAYOUT],
  // QuadVee layouts
  ['geometric-quadvee', GEOMETRIC_QUADVEE_LAYOUT],
  ['battlemech-quadvee', BATTLEMECH_QUADVEE_LAYOUT],
]);

/**
 * Get a layout configuration by ID
 */
export function getLayoutConfig(id: string): MechLayoutConfig | undefined {
  return LAYOUT_REGISTRY.get(id);
}

/**
 * Get all available mech configuration types
 */
export function getMechConfigTypes(): MechConfigType[] {
  return ['biped', 'quad', 'tripod', 'lam', 'quadvee'];
}

/**
 * Get layout ID for a mech configuration and style
 */
export function getLayoutIdForConfig(
  configType: MechConfigType,
  style: 'geometric' | 'battlemech' | 'realistic' = 'geometric',
): string {
  return `${style}-${configType}`;
}

// ============================================================================
// Main Hook
// ============================================================================

export interface UseResolvedLayoutResult {
  /** Get position for a specific location */
  getPosition: (location: MechLocation) => ResolvedPosition | undefined;
  /** The viewBox string for SVG */
  viewBox: string;
  /** Layout bounds */
  bounds: ResolvedLayout['bounds'];
}

/**
 * Hook to get a resolved layout for a mech configuration
 *
 * @param layoutId - The layout configuration ID (e.g., 'geometric-biped')
 * @param options - Optional resolution options
 * @returns Resolved layout with helper functions
 *
 * @example
 * ```tsx
 * const { getPosition, viewBox } = useResolvedLayout('geometric-biped');
 * const head = getPosition(MechLocation.HEAD);
 * ```
 */
export function useResolvedLayout(
  layoutId: string,
  options: LayoutResolveOptions = {},
): UseResolvedLayoutResult {
  const config = useMemo(() => {
    const cfg = getLayoutConfig(layoutId);
    if (!cfg) {
      logger.warn(
        `Layout '${layoutId}' not found, falling back to geometric-biped`,
      );
      return GEOMETRIC_BIPED_LAYOUT;
    }
    return cfg;
  }, [layoutId]);

  const layout = useMemo(() => {
    return resolveLayout(config, options);
  }, [config, options]);

  const getPosition = useMemo(() => {
    return (location: MechLocation): ResolvedPosition | undefined => {
      return layout.positions[location];
    };
  }, [layout.positions]);

  return {
    getPosition,
    viewBox: layout.viewBox,
    bounds: layout.bounds,
  };
}
