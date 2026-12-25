import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IUnitGameState } from '@/types/gameplay';
import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { hasClanChassis } from '@/utils/construction/validate-bv-chassis';
import { isClanCaseSourceId } from '@/utils/construction/vehicle/equipmentMounts';
import {
  normalizeEquipmentSignalKey,
  normalizedWithoutTechPrefix,
} from '@/utils/equipment/equipmentNameKeys';

import {
  criticalSlotsFromFullUnit,
  equipmentSignalsFromFullUnit,
} from './UnitHydrationEquipment';
import { runnerCriticalLocationFromCatalogLocation } from './UnitHydrationLocations';

type UnitCaseProtection = NonNullable<IUnitGameState['caseProtection']>;
type UnitCaseProtectionLevel = UnitCaseProtection[string];

function isCaseIIEquipmentSignal(normalized: string): boolean {
  return ['caseii', 'case2'].includes(normalized);
}

function isStandardCASEEquipmentSignal(normalized: string): boolean {
  return ['case', 'casep', 'caseprototype', 'prototypecase'].includes(
    normalized,
  );
}

function classifyCASEProtection(id: string): UnitCaseProtectionLevel | null {
  const normalized = normalizeEquipmentSignalKey(id);
  const withoutTechPrefix = normalizedWithoutTechPrefix(normalized);
  if (isCaseIIEquipmentSignal(withoutTechPrefix)) {
    return 'case_ii';
  }
  if (isStandardCASEEquipmentSignal(withoutTechPrefix)) {
    return 'case';
  }
  return null;
}

/**
 * A Clan chassis, and any 'Mech that mounts Clan CASE, has CASE in every
 * location that holds something explosive (MegaMek 48fcb2f64 Mek.addClanCase,
 * Mek.java:3391-3422). CASE is only asked for where something explodes, so
 * every location is listed. The catalog does not keep the locations two units
 * opt out of (MtfFile.java:314-324).
 */
function hasClanCASE(fullUnit: IFullUnit): boolean {
  return (
    hasClanChassis(fullUnit as unknown as ISerializedUnit, fullUnit.id) ||
    equipmentSignalsFromFullUnit(fullUnit).some(({ id }) =>
      isClanCaseSourceId(id),
    )
  );
}

export function hydrateCASEProtectionFromFullUnit(
  fullUnit: IFullUnit,
): IUnitGameState['caseProtection'] | undefined {
  const protectionByLocation: Record<string, UnitCaseProtectionLevel> = {};

  for (const signal of equipmentSignalsFromFullUnit(fullUnit)) {
    if (signal.sourceLocation === undefined) continue;
    const runnerLocation = runnerCriticalLocationFromCatalogLocation(
      signal.sourceLocation,
    );
    if (runnerLocation === undefined) continue;

    const protection = classifyCASEProtection(signal.id);
    if (protection === null) continue;

    const current = protectionByLocation[runnerLocation];
    if (current === 'case_ii') continue;
    protectionByLocation[runnerLocation] = protection;
  }

  if (hasClanCASE(fullUnit)) {
    for (const location of Object.keys(criticalSlotsFromFullUnit(fullUnit))) {
      const runnerLocation =
        runnerCriticalLocationFromCatalogLocation(location);
      if (runnerLocation) protectionByLocation[runnerLocation] ??= 'case';
    }
  }

  return Object.keys(protectionByLocation).length > 0
    ? protectionByLocation
    : undefined;
}
