/**
 * Aerospace Structure Tab Component
 *
 * Configuration of aerospace chassis, engine, thrust, and cockpit settings.
 * Includes sub-type selector, aerospace-canonical engine type, fuel tonnage,
 * crew editor (small craft), and live validation error display.
 *
 * The body is composed from focused sub-section components which each
 * subscribe to useAerospaceStore for the slice they own. This file orchestrates
 * the layout, the small-craft-only branches, and the validation pipeline.
 *
 * @spec openspec/changes/add-aerospace-construction/specs/aerospace-unit-system/spec.md
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 4.2.1
 */

import React, { useCallback, useMemo } from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import {
  AerospaceArc,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { mapAerospaceLocationToArc } from '@/utils/construction/aerospace/armorArcCalculations';
import { makeSmallCraftCrew } from '@/utils/construction/aerospace/crewCalculations';
import { validateAerospaceUnit } from '@/utils/construction/aerospace/validationRules';
import { formatTons } from '@/utils/formatting';

import { customizerStyles as cs } from '../styles';
import { ChassisSection } from './AerospaceStructureTab.ChassisSection';
import { CockpitSection } from './AerospaceStructureTab.CockpitSection';
import { CrewEditor } from './AerospaceStructureTab.CrewEditor';
import { EngineSection } from './AerospaceStructureTab.EngineSection';
import { HeatSection } from './AerospaceStructureTab.HeatSection';
import { ValidationPanel } from './AerospaceStructureTab.ValidationPanel';

interface AerospaceStructureTabProps {
  readOnly?: boolean;
  className?: string;
}

export function AerospaceStructureTab({
  readOnly = false,
  className = '',
}: AerospaceStructureTabProps): React.ReactElement {
  // Sub-type and validation inputs — pulled here because the orchestrator
  // owns the small-craft-only branches and the cross-section validation call.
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
  const setCrew = useAerospaceStore((s) => s.setCrew);

  const isSmallCraft = aerospaceSubType === AerospaceSubType.SMALL_CRAFT;

  // Crew values with safe defaults for the sub-components
  const crewCount = crew?.crew ?? 0;
  const passengerCount = crew?.passengers ?? 0;
  const marineCount = crew?.marines ?? 0;
  const quartersTons = crew?.quartersTons ?? 0;

  // Build arc allocation map for validation (convert from AerospaceLocation to AerospaceArc)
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

  // Compute live validation errors for display
  const validationErrors = useMemo(
    () =>
      validateAerospaceUnit({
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
    ],
  );

  const handleCrewChange = useCallback(
    (newCrew: number, newPassengers: number, newMarines: number) => {
      setCrew(makeSmallCraftCrew(newCrew, newPassengers, newMarines));
    },
    [setCrew],
  );

  return (
    <div
      className={`${cs.panel.main} ${className}`}
      data-testid="aerospace-structure-tab"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChassisSection readOnly={readOnly} />
        <EngineSection readOnly={readOnly} />
        <CockpitSection readOnly={readOnly} />
        <HeatSection readOnly={readOnly} />

        {/* Crew Editor — small craft only */}
        {isSmallCraft && (
          <CrewEditor
            crewCount={crewCount}
            passengers={passengerCount}
            marines={marineCount}
            readOnly={readOnly}
            onCrewChange={handleCrewChange}
          />
        )}

        {/* Crew Quarters Summary — small craft only */}
        {isSmallCraft && quartersTons > 0 && (
          <div
            className={`${cs.panel.summary} col-span-1 lg:col-span-2`}
            data-testid="aerospace-quarters-summary"
          >
            <span className={cs.text.label}>Quarters Tonnage:</span>
            <span className={`${cs.text.value} ml-2`}>
              {formatTons(quartersTons)}
            </span>
          </div>
        )}
      </div>

      {/* Validation Errors — spans full width */}
      <ValidationPanel errors={validationErrors} />
    </div>
  );
}

export default AerospaceStructureTab;
