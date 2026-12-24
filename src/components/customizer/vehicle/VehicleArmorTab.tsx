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

import { ArmorActions, ArmorLocationRow } from '../shared/ArmorParts';
import { useArmorTonnageInput } from '../shared/useArmorTonnageInput';
import { customizerStyles as cs } from '../styles';
import { useVehicleArmorAutoAllocate } from './useVehicleArmorAutoAllocate';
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
  const autoAllocate = useVehicleArmorAutoAllocate();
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
    autoAllocate();
  }, [readOnly, view.canAutoAllocate, layout.canAutoAllocate, autoAllocate]);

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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
        {/* Armor Configuration Section */}
        <section data-testid="vehicle-armor-config-section">
          <h3 className={cs.text.sectionTitle}>Armor Configuration</h3>

          <VehicleArmorConfigFields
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

          <ArmorActions
            testIds={{
              autoAllocate: 'vehicle-armor-auto-allocate',
              maximize: 'vehicle-armor-maximize',
            }}
            offReason={
              view.unavailableReason
                ? { id: unavailableId }
                : {
                    text: layout.canAutoAllocate
                      ? 'Raise the armor weight to get points to allocate.'
                      : 'Automatic allocation is unavailable for this armor layout.',
                  }
            }
            readOnly={readOnly}
            onAutoAllocate={handleAutoAllocate}
            onMaximize={handleMaximizeArmor}
            onClear={clearAllArmor}
            canAutoAllocate={view.canAutoAllocate && layout.canAutoAllocate}
            canMaximize={view.canMaximize}
          />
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
                <ArmorLocationRow
                  key={location}
                  label={label}
                  value={currentValue}
                  max={maxValue}
                  sliderMax={
                    maxValue ??
                    Math.max(view.hasPoints ? availablePoints : 0, currentValue)
                  }
                  readOnly={readOnly}
                  onChange={(points) =>
                    handleLocationArmorChange(location, points)
                  }
                />
              );
            })}
          </div>
        </section>

        <VehicleArmorDiagram className="lg:col-span-2 xl:col-span-1" />
      </div>
    </div>
  );
}
