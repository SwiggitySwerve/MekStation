/**
 * Vehicle Structure Tab Component
 *
 * Configuration of vehicle structural components (tonnage, motion type, engine)
 * and chassis options. Based on StructureTab.tsx patterns for BattleMechs.
 */

import React, { useCallback, useId, useState } from 'react';

import { getVehicleMaxTonnage } from '@/services/construction/constructionConstants';
import { useVehicleStore } from '@/stores/useVehicleStore';
import { type VehicleEngineType } from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';
import { formatTons } from '@/utils/formatting';
import { isValidWeight } from '@/utils/physical/weightUtils';

import { VehicleQuirksCard } from '../quirks/FamilyQuirksCards';
import { customizerStyles as cs } from '../styles';
import { SelectOptions } from '../tabs/SelectOptions';
import { VehicleSpecialFeaturesSection } from './VehicleSpecialFeaturesSection';
import {
  getEngineTypeOptions,
  MOTION_TYPE_OPTIONS,
  STRUCTURE_TYPE_OPTIONS,
  TURRET_TYPE_OPTIONS,
} from './vehicleStructureOptions';
import { VehicleTonnageField } from './VehicleTonnageField';

// =============================================================================
// =============================================================================
// Types
// =============================================================================

interface VehicleStructureTabProps {
  /** Read-only mode */
  readOnly?: boolean;
  /** Additional CSS classes */
  className?: string;
}

/** Partial input never erases an allocation or turns an absent source into zero. */
function SupportFuelInput({ readOnly }: { readOnly: boolean }) {
  const id = useId();
  const fuel = useVehicleStore((s) => s.fuelTonnage);
  const setFuel = useVehicleStore((s) => s.setFuelTonnage);
  const [draft, setDraft] = useState<string | null>(null);
  const invalid =
    draft !== null && draft !== '' && !isValidWeight(Number(draft));
  return (
    <div className="mb-4">
      <label className={cs.text.label} htmlFor={id}>
        Fuel mass (t)
      </label>
      <input
        id={id}
        type="number"
        min={0}
        step="any"
        value={draft ?? fuel ?? ''}
        disabled={readOnly}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-error` : undefined}
        onBlur={() => setDraft(null)}
        onChange={({ currentTarget: { value, valueAsNumber } }) => {
          setDraft(value);
          if (isValidWeight(valueAsNumber)) setFuel(valueAsNumber);
        }}
        className={`${cs.input.number} mt-1 w-24`}
      />
      {invalid && (
        <p id={`${id}-error`} className="text-sm text-red-400">
          Enter zero or a positive fuel mass.
        </p>
      )}
    </div>
  );
}

// =============================================================================
// Component
// =============================================================================

/**
 * Vehicle structure configuration tab
 *
 * Uses useVehicleStore() to access the current vehicle's state.
 */
export function VehicleStructureTab({
  readOnly = false,
  className = '',
}: VehicleStructureTabProps): React.ReactElement {
  const id = useId();
  // Get vehicle state from context
  const tonnage = useVehicleStore((s) => s.tonnage);
  const motionType = useVehicleStore((s) => s.motionType);
  const unitType = useVehicleStore((s) => s.unitType);
  const engineType = useVehicleStore((s) => s.engineType);
  const engineRating = useVehicleStore((s) => s.engineRating);
  const cruiseMP = useVehicleStore((s) => s.cruiseMP);
  const flankMP = useVehicleStore((s) => s.flankMP);
  const turret = useVehicleStore((s) => s.turret);
  const isOmni = useVehicleStore((s) => s.isOmni);

  // Construction fields
  const structureType = useVehicleStore((s) => s.structureType);
  const crewSize = useVehicleStore((s) => s.crewSize);
  const passengerSlots = useVehicleStore((s) => s.passengerSlots);

  // Special features
  const hasEnvironmentalSealing = useVehicleStore(
    (s) => s.hasEnvironmentalSealing,
  );
  const hasFlotationHull = useVehicleStore((s) => s.hasFlotationHull);
  const isAmphibious = useVehicleStore((s) => s.isAmphibious);
  const hasTrailerHitch = useVehicleStore((s) => s.hasTrailerHitch);
  const isTrailer = useVehicleStore((s) => s.isTrailer);

  // Get actions from context
  const setTonnage = useVehicleStore((s) => s.setTonnage);
  const setMotionType = useVehicleStore((s) => s.setMotionType);
  const setEngineType = useVehicleStore((s) => s.setEngineType);
  const setCruiseMP = useVehicleStore((s) => s.setCruiseMP);
  const setTurretType = useVehicleStore((s) => s.setTurretType);
  const setIsOmni = useVehicleStore((s) => s.setIsOmni);
  const setStructureType = useVehicleStore((s) => s.setStructureType);
  const setPassengerSlots = useVehicleStore((s) => s.setPassengerSlots);
  const setEnvironmentalSealing = useVehicleStore(
    (s) => s.setEnvironmentalSealing,
  );
  const setFlotationHull = useVehicleStore((s) => s.setFlotationHull);
  const setAmphibious = useVehicleStore((s) => s.setAmphibious);
  const setTrailerHitch = useVehicleStore((s) => s.setTrailerHitch);
  const setIsTrailer = useVehicleStore((s) => s.setIsTrailer);

  // Superheavy eligibility follows the entered weight, not the current flag.
  const support = unitType === UnitType.SUPPORT_VEHICLE;
  const handleMotionTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const newMotionType = e.target.value as GroundMotionType;
      setMotionType(newMotionType);

      // Clamp tonnage if needed for new motion type
      const maxTonnage = getVehicleMaxTonnage(newMotionType, support);
      if (tonnage > maxTonnage) {
        setTonnage(maxTonnage);
      }
    },
    [setMotionType, setTonnage, tonnage, support],
  );

  const handleEngineTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setEngineType(e.target.value as VehicleEngineType);
    },
    [setEngineType],
  );

  const handleCruiseMPChange = useCallback(
    (newCruiseMP: number) => {
      const clamped = Math.max(1, Math.min(20, newCruiseMP));
      setCruiseMP(clamped);
    },
    [setCruiseMP],
  );

  const handleTurretTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setTurretType(e.target.value as TurretType);
    },
    [setTurretType],
  );

  // Filter turret options based on motion type
  const availableTurretOptions =
    motionType === GroundMotionType.VTOL
      ? TURRET_TYPE_OPTIONS.filter(
          (t) => t.value === TurretType.NONE || t.value === TurretType.CHIN,
        )
      : TURRET_TYPE_OPTIONS.filter((t) => t.value !== TurretType.CHIN);
  const motionSelectOptions = MOTION_TYPE_OPTIONS.map(({ value, label }) => ({
    value,
    label: `${label} (max ${formatTons(getVehicleMaxTonnage(value, support))})`,
  }));

  return (
    <div
      className={`${cs.panel.main} ${className}`}
      data-testid="vehicle-structure-tab"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Chassis Section */}
        <section data-testid="vehicle-chassis-section">
          <h3 className={cs.text.sectionTitle}>Chassis</h3>

          {/* Tonnage */}
          <VehicleTonnageField readOnly={readOnly} />

          {/* Motion Type */}
          <div className="mb-4">
            <label className={cs.text.label} htmlFor={`${id}-motion`}>
              Motion Type
            </label>
            <select
              id={`${id}-motion`}
              value={motionType}
              onChange={handleMotionTypeChange}
              disabled={readOnly}
              className={`${cs.select.full} mt-1`}
              data-testid="vehicle-motion-type-select"
            >
              <SelectOptions options={motionSelectOptions} />
            </select>
          </div>

          {/* Turret Configuration */}
          <div className="mb-4">
            <label className={cs.text.label}>Turret</label>
            <select
              value={turret?.type ?? TurretType.NONE}
              onChange={handleTurretTypeChange}
              disabled={readOnly}
              className={`${cs.select.full} mt-1`}
            >
              <SelectOptions options={availableTurretOptions} />
            </select>
          </div>

          {/* Internal Structure Type */}
          <div className="mb-4">
            <label className={cs.text.label}>Internal Structure</label>
            <select
              value={structureType}
              onChange={(e) =>
                setStructureType(e.target.value as VehicleStructureType)
              }
              disabled={readOnly}
              className={`${cs.select.full} mt-1`}
              data-testid="vehicle-structure-type-select"
            >
              <SelectOptions options={STRUCTURE_TYPE_OPTIONS} />
            </select>
          </div>

          {/* Crew: derived from the design (Compute.getFullCrewSize), display
              only; unknown (null) until the catalog and every mount resolve */}
          <div className="mb-4">
            <span className={cs.text.label}>Crew</span>
            <div className="mt-1 flex items-center gap-2">
              <span data-testid="vehicle-crew-size">
                {crewSize === null ? 'Unknown' : crewSize}
              </span>
              {crewSize !== null && (
                <span className={cs.text.secondary}>
                  required by the design
                </span>
              )}
            </div>
          </div>

          {/* Passenger Slots */}
          <div className="mb-4">
            <label className={cs.text.label}>Passenger Slots</label>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="number"
                value={passengerSlots}
                onChange={(e) => setPassengerSlots(Number(e.target.value))}
                min={0}
                max={99}
                step={1}
                disabled={readOnly}
                className={`${cs.input.number} w-16`}
                data-testid="vehicle-passenger-slots-input"
              />
              <span className={cs.text.secondary}>passengers</span>
            </div>
          </div>

          {/* OmniVehicle Toggle */}
          <div className="mb-4">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={isOmni}
                onChange={(e) => setIsOmni(e.target.checked)}
                disabled={readOnly}
                className="border-border-theme bg-surface-raised rounded"
              />
              <span className={cs.text.label}>OmniVehicle</span>
            </label>
          </div>
        </section>

        {/* Engine & Movement Section */}
        <section data-testid="vehicle-engine-section">
          <h3 className={cs.text.sectionTitle}>Engine & Movement</h3>

          {/* Engine Type */}
          <div className="mb-4">
            <label className={cs.text.label} htmlFor={`${id}-engine`}>
              Engine Type
            </label>
            <select
              id={`${id}-engine`}
              value={engineType}
              onChange={handleEngineTypeChange}
              disabled={readOnly || isTrailer}
              className={`${cs.select.full} mt-1`}
              data-testid="vehicle-engine-type-select"
            >
              <SelectOptions
                options={getEngineTypeOptions(unitType, engineType, isTrailer)}
              />
            </select>
            {isTrailer && (
              <p className={cs.text.secondary}>Trailers have no engine</p>
            )}
          </div>

          {/* Engine Rating (read-only, derived) */}
          <div className="mb-4">
            <label className={cs.text.label}>Engine Rating</label>
            <div
              className={`${cs.text.value} mt-1`}
              data-testid="vehicle-engine-rating"
            >
              {engineRating}
            </div>
          </div>

          {/* Cruise MP */}
          <div className="mb-4">
            <label className={cs.text.label} htmlFor={`${id}-cruise`}>
              Cruise MP
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id={`${id}-cruise`}
                type="number"
                value={cruiseMP}
                onChange={(e) => handleCruiseMPChange(Number(e.target.value))}
                min={1}
                max={20}
                step={1}
                disabled={readOnly || isTrailer}
                className={`${cs.input.number} w-16`}
                data-testid="vehicle-cruise-mp-input"
              />
              <span className={cs.text.secondary}>hexes</span>
            </div>
          </div>

          {support && <SupportFuelInput readOnly={readOnly} />}

          {/* Flank MP (read-only, derived) */}
          <div className="mb-4">
            <label className={cs.text.label}>Flank MP</label>
            <div
              className={`${cs.text.value} mt-1`}
              data-testid="vehicle-flank-mp"
            >
              {flankMP}
            </div>
          </div>
        </section>

        <VehicleSpecialFeaturesSection
          readOnly={readOnly}
          hasEnvironmentalSealing={hasEnvironmentalSealing}
          hasFlotationHull={hasFlotationHull}
          isAmphibious={isAmphibious}
          hasTrailerHitch={hasTrailerHitch}
          isTrailer={isTrailer}
          setEnvironmentalSealing={setEnvironmentalSealing}
          setFlotationHull={setFlotationHull}
          setAmphibious={setAmphibious}
          setTrailerHitch={setTrailerHitch}
          setIsTrailer={setIsTrailer}
        />
      </div>

      <VehicleQuirksCard className="mt-4" readOnly={readOnly} />
    </div>
  );
}
