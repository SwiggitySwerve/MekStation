/**
 * The live VAL-AERO-* result for the aerospace unit being edited. One owner
 * for the Structure tab's error panel and the status bar's Build Status.
 */

import { useMemo } from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import {
  AerospaceArc,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { mapAerospaceLocationToArc } from '@/utils/construction/aerospace/armorArcCalculations';
import {
  validateAerospaceUnit,
  type AerospaceValidationError,
} from '@/utils/construction/aerospace/validationRules';
import { c3NetworkErrors } from '@/utils/equipment/c3Equipment';

export function useAerospaceValidationErrors(): AerospaceValidationError[] {
  const tonnage = useAerospaceStore((s) => s.tonnage);
  const supportState = useAerospaceStore((s) =>
    s.isFixedWingSupport ? s : undefined,
  );
  const aerospaceSubType = useAerospaceStore((s) => s.aerospaceSubType);
  const aerospaceEngineType = useAerospaceStore((s) => s.aerospaceEngineType);
  const safeThrust = useAerospaceStore((s) => s.safeThrust);
  const fuelTons = useAerospaceStore((s) => s.fuelTons);
  const structuralIntegrity = useAerospaceStore((s) => s.structuralIntegrity);
  const crew = useAerospaceStore((s) => s.crew);
  const armorAllocation = useAerospaceStore((s) => s.armorAllocation);
  const armorType = useAerospaceStore((s) => s.armorType);
  const armorTypeByArc = useAerospaceStore((s) => s.armorTypeByArc);
  const armorTonnage = useAerospaceStore((s) => s.armorTonnage);
  const smallCraftArmorType = useAerospaceStore((s) => s.smallCraftArmorType);
  const smallCraftArmorTechBase = useAerospaceStore(
    (s) => s.smallCraftArmorTechBase,
  );
  const motionType = useAerospaceStore((s) => s.motionType);
  const techBase = useAerospaceStore((s) => s.techBase);
  const equipment = useAerospaceStore((s) => s.equipment);

  const isSmallCraft = aerospaceSubType === AerospaceSubType.SMALL_CRAFT;
  const crewCount = crew?.crew ?? 0;
  const quartersTons = crew?.quartersTons ?? 0;

  // Arc allocation for validation (AerospaceLocation to AerospaceArc).
  const arcAllocationForValidation = useMemo<
    Partial<Record<AerospaceArc, number>>
  >(
    () =>
      Object.fromEntries(
        Object.values(AerospaceLocation).map((location) => [
          mapAerospaceLocationToArc(location, aerospaceSubType),
          armorAllocation[location] ?? 0,
        ]),
      ),
    [armorAllocation, aerospaceSubType],
  );

  return useMemo(
    () => [
      ...validateAerospaceUnit({
        tonnage,
        isFixedWingSupport: supportState !== undefined,
        fixedWingSupport: supportState ? { state: supportState } : undefined,
        subType: aerospaceSubType,
        engineType: aerospaceEngineType,
        safeThrust,
        structuralIntegrity,
        fuelTons,
        arcArmor: arcAllocationForValidation,
        quartersTons,
        crewCount,
        smallCraftArmor: isSmallCraft
          ? {
              tonnage,
              structuralIntegrity,
              armorType,
              armorTonnage,
              smallCraftArmorType,
              smallCraftArmorTechBase,
              motionType,
              techBase,
            }
          : undefined,
        fighterArmor:
          !isSmallCraft && supportState === undefined
            ? {
                armorType,
                armorTonnage,
                armorTypeByArc,
              }
            : undefined,
      }),
      // Not for small craft; see c3NetworkErrors.
      ...(isSmallCraft
        ? []
        : c3NetworkErrors(equipment.map((mount) => mount.equipmentId))
      ).map((message) => ({ ruleId: 'VAL-AERO-NETWORK', message })),
    ],
    [
      tonnage,
      supportState,
      aerospaceSubType,
      aerospaceEngineType,
      safeThrust,
      structuralIntegrity,
      fuelTons,
      arcAllocationForValidation,
      quartersTons,
      crewCount,
      isSmallCraft,
      armorType,
      armorTypeByArc,
      armorTonnage,
      smallCraftArmorType,
      smallCraftArmorTechBase,
      motionType,
      techBase,
      equipment,
    ],
  );
}
