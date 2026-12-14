/**
 * Vehicle Armor Tab Component
 *
 * Configuration of vehicle armor type, tonnage, and per-location allocation.
 * Vehicles have simpler armor distribution: Front, Left, Right, Rear, Turret (optional), Rotor (VTOL).
 *
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 3.2
 */

import React, { useCallback, useId, useMemo } from 'react';

import { useVehicleStore } from '@/stores/useVehicleStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import {
  getVehicleArmorEditorLayout,
  getVehicleArmorEditorFigures,
  getMaxVehicleArmorForLocation,
  selectVehicleBarMaterialRating,
  type VehicleArmorLocation,
} from '@/utils/construction/vehicle/editorArmor';
import { isValidWeight } from '@/utils/physical/weightUtils';

import { useArmorTonnageInput } from '../shared/useArmorTonnageInput';
import { customizerStyles as cs } from '../styles';
import { VehicleArmorDiagram } from './VehicleArmorDiagram';
import {
  VehicleArmorConfigFields,
  VehicleArmorSummary,
} from './VehicleArmorTabSections';
import {
  buildVehicleArmorTabViewModel,
  parseBarMaterialSelection,
  parseBarProtectionSelection,
} from './vehicleSupportArmorPresentation';

interface VehicleArmorTabProps {
  /** Read-only mode */
  readOnly?: boolean;
  /** Additional CSS classes */
  className?: string;
}

/**
 * Vehicle armor configuration tab
 */
export function VehicleArmorTab({
  readOnly = false,
  className = '',
}: VehicleArmorTabProps): React.ReactElement {
  const idPrefix = useId();
  const armorTypeId = `${idPrefix}-armor-type`;
  const barMaterialId = `${idPrefix}-bar-material`;
  const barRatingId = `${idPrefix}-bar-rating`;
  const armorTonnageId = `${idPrefix}-armor-tonnage`;
  const barNoteId = `${idPrefix}-bar-note`;
  const unavailableId = `${idPrefix}-unavailable`;

  // Get vehicle state from context
  const tonnage = useVehicleStore((s) => s.tonnage);
  const motionType = useVehicleStore((s) => s.motionType);
  const turret = useVehicleStore((s) => s.turret);
  const secondaryTurret = useVehicleStore((s) => s.secondaryTurret);
  const armorType = useVehicleStore((s) => s.armorType);
  const usesBarArmor = useVehicleStore((s) => s.usesBarArmor);
  const barRating = useVehicleStore((s) => s.barRating);
  const barMaterialRating = useVehicleStore(selectVehicleBarMaterialRating);
  const armorTechRating = useVehicleStore((s) => s.armorTechRating);
  const armorTonnage = useVehicleStore((s) => s.armorTonnage);
  const armorAllocation = useVehicleStore((s) => s.armorAllocation);

  // Get actions from context
  const setArmorType = useVehicleStore((s) => s.setArmorType);
  const setBarRating = useVehicleStore((s) => s.setBarRating);
  const setBarMaterialRating = useVehicleStore((s) => s.setBarMaterialRating);
  const setArmorTonnage = useVehicleStore((s) => s.setArmorTonnage);
  const setLocationArmor = useVehicleStore((s) => s.setLocationArmor);
  const autoAllocateArmor = useVehicleStore((s) => s.autoAllocateArmor);
  const clearAllArmor = useVehicleStore((s) => s.clearAllArmor);

  const unitType = useVehicleStore((s) => s.unitType);

  const armorProfile = useMemo(
    () =>
      getVehicleArmorProfile({
        tonnage,
        unitType,
        motionType,
        turret,
        secondaryTurret,
        usesBarArmor,
      }),
    [tonnage, unitType, motionType, turret, secondaryTurret, usesBarArmor],
  );
  const layout = getVehicleArmorEditorLayout(armorProfile);
  const figures = getVehicleArmorEditorFigures({
    tonnage,
    armorType,
    armorTonnage,
    barRating,
    barMaterialRating,
    armorTechRating,
    armorAllocation,
    profile: armorProfile,
  });
  const { availablePoints, maxUsefulTonnage } = figures;
  const view = buildVehicleArmorTabViewModel(
    {
      unitType,
      tonnage,
      armorType,
      usesBarArmor,
      barRating,
      barMaterialRating,
      armorTechRating,
      armorTonnage,
    },
    figures,
  );

  // Handlers
  const handleArmorTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      if (e.target.value !== 'BAR')
        setArmorType(e.target.value as ArmorTypeEnum);
    },
    [setArmorType],
  );

  const handleBarMaterialChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const rating = parseBarMaterialSelection(e.target.value);
      if (rating !== null) {
        setBarMaterialRating(rating);
      }
    },
    [setBarMaterialRating],
  );

  const handleBarRatingChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const parsed = parseBarProtectionSelection(e.target.value);
      if (parsed.kind === 'clear') {
        setBarRating(null);
      } else if (parsed.kind === 'rating') {
        setBarRating(parsed.rating);
      }
    },
    [setBarRating],
  );

  const handleLocationArmorChange = useCallback(
    (location: VehicleArmorLocation, points: number) => {
      if (readOnly || !Number.isFinite(points)) return;
      setLocationArmor(location, Math.max(0, Math.trunc(points)));
    },
    [readOnly, setLocationArmor],
  );

  const handleArmorTonnageChange = useCallback(
    (nextTons: number) => {
      if (readOnly || !view.canEditTonnage || !isValidWeight(nextTons)) return;
      setArmorTonnage(nextTons);
    },
    [readOnly, view.canEditTonnage, setArmorTonnage],
  );

  const armorInput = useArmorTonnageInput(
    armorTonnage,
    handleArmorTonnageChange,
    view.canEditTonnage ? maxUsefulTonnage : Number.NaN,
    view.isSmallSupport ? { unit: 'kg' } : undefined,
  );

  const handleAutoAllocate = useCallback(() => {
    if (readOnly || !view.canAutoAllocate || !layout.canAutoAllocate) return;
    autoAllocateArmor();
  }, [
    readOnly,
    view.canAutoAllocate,
    layout.canAutoAllocate,
    autoAllocateArmor,
  ]);

  const handleMaximizeArmor = useCallback(() => {
    if (readOnly || !view.canMaximize || !isValidWeight(maxUsefulTonnage)) {
      return;
    }
    setArmorTonnage(maxUsefulTonnage);
  }, [readOnly, view.canMaximize, setArmorTonnage, maxUsefulTonnage]);

  return (
    <div
      className={`${cs.panel.main} ${className}`}
      data-testid="vehicle-armor-tab"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Armor Configuration Section */}
        <section data-testid="vehicle-armor-config-section">
          <h3 className={cs.text.sectionTitle}>Armor Configuration</h3>

          <VehicleArmorConfigFields
            armorTypeId={armorTypeId}
            barMaterialId={barMaterialId}
            barRatingId={barRatingId}
            armorTonnageId={armorTonnageId}
            barNoteId={barNoteId}
            unavailableId={unavailableId}
            readOnly={readOnly}
            armorType={armorType}
            view={view}
            armorInput={armorInput}
            onArmorTypeChange={handleArmorTypeChange}
            onBarMaterialChange={handleBarMaterialChange}
            onBarRatingChange={handleBarRatingChange}
          />

          <VehicleArmorSummary
            view={view}
            figures={figures}
            unavailableId={unavailableId}
          />

          {/* Action Buttons */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleAutoAllocate}
              disabled={
                readOnly || !view.canAutoAllocate || !layout.canAutoAllocate
              }
              className={cs.button.action}
            >
              Auto-Allocate
            </button>
            <button
              type="button"
              onClick={handleMaximizeArmor}
              disabled={readOnly || !view.canMaximize}
              className={cs.button.action}
              data-testid="vehicle-armor-maximize"
            >
              Maximize
            </button>
            <button
              type="button"
              onClick={clearAllArmor}
              disabled={readOnly}
              className={`${cs.button.action} bg-red-600 hover:bg-red-500`}
            >
              Clear
            </button>
          </div>
        </section>

        {/* Location Allocation Section */}
        <section data-testid="vehicle-armor-allocation-section">
          <h3 className={cs.text.sectionTitle}>Location Allocation</h3>

          <div className="space-y-3">
            {layout.locations.map(({ location, label }) => {
              const currentValue = armorAllocation[location] ?? 0;
              const maxValue = getMaxVehicleArmorForLocation({
                tonnage,
                location,
                profile: armorProfile,
              });

              return (
                <div key={location} className="flex min-w-0 items-center gap-2">
                  <span className={`${cs.text.label} w-24`}>{label}</span>
                  <input
                    aria-label={`${label} armor slider`}
                    type="range"
                    value={currentValue}
                    onChange={(e) =>
                      handleLocationArmorChange(
                        location,
                        e.currentTarget.valueAsNumber,
                      )
                    }
                    min={0}
                    max={
                      maxValue ??
                      Math.max(
                        view.hasPoints ? availablePoints : 0,
                        currentValue,
                      )
                    }
                    disabled={readOnly || maxValue === 0}
                    className="min-w-0 flex-1"
                  />
                  <div className="flex shrink-0 items-center gap-1">
                    <input
                      aria-label={`${label} armor allocation`}
                      type="number"
                      value={currentValue}
                      onChange={(e) => {
                        if (e.target.value.trim() === '') return;
                        handleLocationArmorChange(
                          location,
                          e.currentTarget.valueAsNumber,
                        );
                      }}
                      min={0}
                      max={maxValue ?? undefined}
                      disabled={readOnly || maxValue === 0}
                      className={`${cs.input.number} w-12`}
                    />
                    {maxValue !== null && (
                      <span className={cs.text.secondary}>/{maxValue}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Vehicle Armor Diagram */}
          <div className="mt-6">
            <VehicleArmorDiagram readOnly={readOnly} />
          </div>
        </section>
      </div>
    </div>
  );
}

export default VehicleArmorTab;
