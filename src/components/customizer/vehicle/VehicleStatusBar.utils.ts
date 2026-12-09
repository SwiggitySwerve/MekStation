import { formatTons } from '@/utils/formatting';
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
      ? 'Unavailable'
      : isLoading
        ? 'Loading'
        : 'Unknown'
    : formatTons(weight);
}
