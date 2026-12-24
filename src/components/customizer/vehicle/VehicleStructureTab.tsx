import React, { useCallback, useState } from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { Input, Select } from '@/components/ui/Input';
import { getVehicleMaxTonnage } from '@/services/construction/constructionConstants';
import { useVehicleStore } from '@/stores/useVehicleStore';
import { type VehicleEngineType } from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { maxExtraCrewSeats } from '@/utils/construction/vehicle/crew';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';
import { formatTons } from '@/utils/formatting';
import { isValidWeight } from '@/utils/physical/weightUtils';

import { VehicleQuirksCard } from '../quirks/FamilyQuirksCards';
import { CountField, DerivedValue, SetOnTab } from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';
import { VehicleSpecialFeaturesSection } from './VehicleSpecialFeaturesSection';
import {
  getEngineTypeOptions,
  MOTION_TYPE_OPTIONS,
  STRUCTURE_TYPE_OPTIONS,
  TURRET_TYPE_OPTIONS,
} from './vehicleStructureOptions';
import { VehicleTonnageField } from './VehicleTonnageField';

interface VehicleStructureTabProps {
  /** Read-only mode */
  readOnly?: boolean;
  /** Additional CSS classes */
  className?: string;
}

/** Partial input never erases an allocation or turns an absent source into zero. */
function SupportFuelInput({ readOnly }: { readOnly: boolean }) {
  const fuel = useVehicleStore((s) => s.fuelTonnage);
  const setFuel = useVehicleStore((s) => s.setFuelTonnage);
  const [draft, setDraft] = useState<string | null>(null);
  const invalid =
    draft !== null && draft !== '' && !isValidWeight(Number(draft));
  return (
    <Input
      variant="compact"
      label="Fuel mass (t)"
      type="number"
      min={0}
      step="any"
      value={draft ?? fuel ?? ''}
      disabled={readOnly}
      error={invalid ? 'Enter zero or a positive fuel mass.' : undefined}
      onBlur={() => setDraft(null)}
      onChange={({ currentTarget: { value, valueAsNumber } }) => {
        setDraft(value);
        if (isValidWeight(valueAsNumber)) setFuel(valueAsNumber);
      }}
    />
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
  const extraCrewSeats = useVehicleStore((s) => s.extraCrewSeats);
  const maxSeats = useVehicleStore(maxExtraCrewSeats);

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
  const setIsOmni = useVehicleStore((s) => s.setIsOmni);
  const setStructureType = useVehicleStore((s) => s.setStructureType);
  const setPassengerSlots = useVehicleStore((s) => s.setPassengerSlots);
  const setExtraCrewSeats = useVehicleStore((s) => s.setExtraCrewSeats);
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

          <div className="space-y-4">
            <VehicleTonnageField readOnly={readOnly} />

            <Select
              variant="compact"
              label="Motion Type"
              value={motionType}
              onChange={handleMotionTypeChange}
              disabled={readOnly}
              options={motionSelectOptions}
              data-testid="vehicle-motion-type-select"
            />

            <DerivedValue label="Turret" note={<SetOnTab tab="Turret" />}>
              {TURRET_TYPE_OPTIONS.find(
                ({ value }) => value === (turret?.type ?? TurretType.NONE),
              )?.label ?? turret?.type}
            </DerivedValue>

            <Select
              variant="compact"
              label="Internal Structure"
              value={structureType}
              onChange={(e) =>
                setStructureType(e.target.value as VehicleStructureType)
              }
              disabled={readOnly}
              options={STRUCTURE_TYPE_OPTIONS}
              data-testid="vehicle-structure-type-select"
            />

            {/* Crew: derived from the design (Compute.getFullCrewSize), display
                only; unknown (null) until the catalog and every mount resolve */}
            <DerivedValue
              label="Crew"
              note={
                crewSize !== null &&
                (extraCrewSeats > 0
                  ? `with ${extraCrewSeats} extra`
                  : 'required by the design')
              }
              data-testid="vehicle-crew-size"
            >
              {crewSize ?? 'Unknown'}
            </DerivedValue>

            {/* A support vehicle has seat bays instead. */}
            {(maxSeats > 0 || extraCrewSeats > 0) && (
              <CountField
                label="Extra Crew Seats"
                note={`0.5 t and one item slot each, at most ${maxSeats}`}
                error={
                  extraCrewSeats > maxSeats &&
                  `${extraCrewSeats} seats, but this vehicle may have at most ${maxSeats}`
                }
                value={extraCrewSeats}
                onChange={setExtraCrewSeats}
                min={0}
                max={maxSeats}
                disabled={readOnly}
                testIds={{ input: 'vehicle-extra-crew-seats-input' }}
              />
            )}

            <CountField
              label="Passenger Slots"
              value={passengerSlots}
              onChange={setPassengerSlots}
              min={0}
              max={99}
              disabled={readOnly}
              testIds={{ input: 'vehicle-passenger-slots-input' }}
            />

            <Checkbox
              label="OmniVehicle"
              checked={isOmni}
              onChange={setIsOmni}
              disabled={readOnly}
            />
          </div>
        </section>

        {/* Engine & Movement Section */}
        <section data-testid="vehicle-engine-section">
          <h3 className={cs.text.sectionTitle}>Engine & Movement</h3>

          <div className="space-y-4">
            <Select
              variant="compact"
              label="Engine Type"
              description={isTrailer ? 'Trailers have no engine' : undefined}
              value={engineType}
              onChange={(e) =>
                setEngineType(e.target.value as VehicleEngineType)
              }
              disabled={readOnly || isTrailer}
              options={getEngineTypeOptions(unitType, engineType, isTrailer)}
              data-testid="vehicle-engine-type-select"
            />

            <DerivedValue
              label="Engine Rating"
              data-testid="vehicle-engine-rating"
            >
              {engineRating}
            </DerivedValue>

            <CountField
              label="Cruise MP"
              value={cruiseMP}
              onChange={(next) => setCruiseMP(Math.max(1, Math.min(20, next)))}
              min={1}
              max={20}
              disabled={readOnly || isTrailer}
              testIds={{ input: 'vehicle-cruise-mp-input' }}
            />

            <DerivedValue label="Flank MP" data-testid="vehicle-flank-mp">
              {flankMP}
            </DerivedValue>

            {support && <SupportFuelInput readOnly={readOnly} />}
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
