/** @spec openspec/specs/tactical-map-interface/spec.md */
import {
  MAP_FILL_STRENGTHS,
  type MapFillStrengths,
} from '@/constants/mapOverlays';
import { useAccessibilityStore } from '@/stores/useAccessibilityStore';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';

/** Light fills, or the heavier ones when either high-contrast setting is on. */
export function useMapFillStrengths(): MapFillStrengths {
  const app = useAccessibilityStore((s) => s.highContrast);
  const tactical = useTacticalSettingsStore((s) => s.highContrast);
  return MAP_FILL_STRENGTHS[app || tactical ? 'highContrast' : 'standard'];
}
