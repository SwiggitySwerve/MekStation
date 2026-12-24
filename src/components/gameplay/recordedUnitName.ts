import { representativeUnitByRef } from '@/lib/campaign/wizard/representativeUnits';

/**
 * A battle records a unit under its pilot's name, or under its design's file
 * name when it has no pilot, as campaign opponents do. That file name is
 * shown as the design's name; any other name is shown as recorded.
 */
export function recordedUnitName(name: string): string {
  return representativeUnitByRef(name)?.unitName ?? name;
}
