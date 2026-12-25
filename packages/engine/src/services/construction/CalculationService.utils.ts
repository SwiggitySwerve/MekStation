/**
 * Calculation Service Utilities
 *
 * Helper functions for type checking and string normalization.
 */

import {
  HEAT_SINK_DEFINITIONS,
  type HeatSinkType,
} from '@/types/construction/HeatSinkType';

/**
 * Whether one heat sink of this type dissipates 2, as HEAT_SINK_DEFINITIONS
 * says (Laser Heat Sinks do). A name the table lacks counts as double when it
 * contains "double".
 */
export function isDoubleHeatSink(heatSinkType: HeatSinkType | string): boolean {
  const definition = HEAT_SINK_DEFINITIONS.find(
    ({ type }) => type === heatSinkType,
  );
  if (definition) return definition.dissipation === 2;
  return heatSinkType.toLowerCase().includes('double');
}
