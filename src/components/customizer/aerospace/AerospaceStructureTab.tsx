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
 * @spec openspec/specs/aerospace-unit-system/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-info-banner/spec.md
 */

import React, { useCallback } from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { makeSmallCraftCrew } from '@/utils/construction/aerospace/crewCalculations';
import { formatTons } from '@/utils/formatting';

import { customizerStyles as cs } from '../styles';
import { ChassisSection } from './AerospaceStructureTab.ChassisSection';
import { CockpitSection } from './AerospaceStructureTab.CockpitSection';
import { CrewEditor } from './AerospaceStructureTab.CrewEditor';
import { EngineSection } from './AerospaceStructureTab.EngineSection';
import { HeatSection } from './AerospaceStructureTab.HeatSection';
import { ValidationPanel } from './AerospaceStructureTab.ValidationPanel';
import { useAerospaceValidationErrors } from './useAerospaceValidationErrors';

interface AerospaceStructureTabProps {
  readOnly?: boolean;
  className?: string;
}

export function AerospaceStructureTab({
  readOnly = false,
  className = '',
}: AerospaceStructureTabProps): React.ReactElement {
  // Small-craft-only branches; the cross-section validation has one owner.
  const aerospaceSubType = useAerospaceStore((s) => s.aerospaceSubType);
  const crew = useAerospaceStore((s) => s.crew);
  const setCrew = useAerospaceStore((s) => s.setCrew);

  const isSmallCraft = aerospaceSubType === AerospaceSubType.SMALL_CRAFT;

  // Crew values with safe defaults for the sub-components
  const crewCount = crew?.crew ?? 0;
  const passengerCount = crew?.passengers ?? 0;
  const marineCount = crew?.marines ?? 0;
  const quartersTons = crew?.quartersTons ?? 0;

  // Live validation errors for display (shared with the Build Status)
  const validationErrors = useAerospaceValidationErrors();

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
