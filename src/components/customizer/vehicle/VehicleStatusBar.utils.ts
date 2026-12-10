import { formatTons } from '@/utils/formatting';

import { EQUIPMENT_DATA_UNAVAILABLE_TEXT } from '../shared/unitStatStatus';
/** Compatibility facade; construction owns vehicle weight composition. */
export { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';
export type {
  EquipmentResolver,
  VehicleWeightState,
  VehicleWeightBreakdown,
} from '@/utils/construction/vehicle/weightComposition';

/** Numeric formatting preserves unavailable mass instead of displaying zero. */
export function formatVehicleWeight(
  weight: number | null,
  isLoading = false,
  isUnavailable = false,
): string {
  return weight === null || !Number.isFinite(weight)
    ? isUnavailable
      ? EQUIPMENT_DATA_UNAVAILABLE_TEXT
      : isLoading
        ? 'Loading'
        : 'Unknown'
    : formatTons(weight);
}
