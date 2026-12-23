import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  CockpitType,
  getNativeCockpitType,
} from '@/types/construction/CockpitType';

const PILOTING_COCKPITS: ReadonlySet<CockpitType> = new Set([
  CockpitType.SMALL,
  CockpitType.SMALL_COMMAND_CONSOLE,
  CockpitType.TORSO_MOUNTED,
]);

/**
 * The cockpit, for a Mek whose cockpit changes its piloting rolls
 * (`cockpitPilotingModifiers`). Every other unit records nothing.
 */
export function hydratePilotingCockpitFromFullUnit(
  fullUnit: IFullUnit,
): CockpitType | undefined {
  const { cockpit, unitType } = fullUnit as {
    cockpit?: unknown;
    unitType?: unknown;
  };
  if (typeof cockpit !== 'string') return undefined;
  if (typeof unitType === 'string' && !/mech/i.test(unitType)) return undefined;
  if (typeof unitType === 'string' && /proto/i.test(unitType)) return undefined;
  const type = getNativeCockpitType(cockpit);
  return type && PILOTING_COCKPITS.has(type) ? type : undefined;
}
