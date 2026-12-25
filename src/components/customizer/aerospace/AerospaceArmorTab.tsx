/**
 * Aerospace Armor Tab Component
 *
 * Configuration of aerospace armor type, tonnage, and per-arc allocation.
 * Aerospace fighters have 4 arcs: Nose, Left Wing, Right Wing, Aft.
 */

import React, { useCallback, useId, useMemo } from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { getTotalAerospaceArmor } from '@/unit-editor/aerospaceState';
import { smallCraftArmor } from '@/utils/construction/aerospace/armor';
import {
  fighterArmor,
  maxArcArmorPointsForLocation,
} from '@/utils/construction/aerospace/armorArcCalculations';
import { getFwsArmorEditorFigures } from '@/utils/construction/aerospace/fwsEditorArmor';
import { isValidWeight } from '@/utils/physical/weightUtils';

import { ArmorActions } from '../shared/ArmorParts';
import { useArmorTonnageInput } from '../shared/useArmorTonnageInput';
import { customizerStyles as cs } from '../styles';
import { AerospaceArmorDiagram } from './AerospaceArmorDiagram';
import {
  AerospaceArcAllocationSection,
  AerospaceArmorConfigFields,
  AerospaceArmorSummary,
} from './AerospaceArmorTabSections';
import {
  buildFwsArmorTabViewModel,
  parseFwsArmorTypeSelection,
} from './fwsArmorTabPresentation';
import { useAerospaceArmorAutoAllocate } from './useAerospaceArmorAutoAllocate';

// =============================================================================
// Constants
// =============================================================================

const ARMOR_TYPE_OPTIONS: { value: ArmorTypeEnum; label: string }[] = [
  { value: ArmorTypeEnum.STANDARD, label: 'Standard' },
  { value: ArmorTypeEnum.FERRO_FIBROUS_IS, label: 'Ferro-Fibrous (IS)' },
  { value: ArmorTypeEnum.FERRO_FIBROUS_CLAN, label: 'Ferro-Fibrous (Clan)' },
  { value: ArmorTypeEnum.LIGHT_FERRO, label: 'Light Ferro-Fibrous' },
  { value: ArmorTypeEnum.HEAVY_FERRO, label: 'Heavy Ferro-Fibrous' },
  { value: ArmorTypeEnum.STEALTH, label: 'Stealth' },
];

// =============================================================================
// Types
// =============================================================================

interface AerospaceArmorTabProps {
  readOnly?: boolean;
  className?: string;
}

// =============================================================================
// Component
// =============================================================================

export function AerospaceArmorTab({
  readOnly = false,
  className = '',
}: AerospaceArmorTabProps): React.ReactElement {
  const unavailableId = useId();

  // Get state from store
  const tonnage = useAerospaceStore((s) => s.tonnage);
  const armorType = useAerospaceStore((s) => s.armorType);
  const armorTonnage = useAerospaceStore((s) => s.armorTonnage);
  const armorAllocation = useAerospaceStore((s) => s.armorAllocation);
  const subType = useAerospaceStore((s) => s.aerospaceSubType);
  const isFixedWingSupport = useAerospaceStore((s) => s.isFixedWingSupport);
  const fwsState = useAerospaceStore((s) =>
    s.isFixedWingSupport ? s : undefined,
  );
  const armorTechRating = useAerospaceStore((s) => s.armorTechRating);
  const smallCraftArmorType = useAerospaceStore((s) => s.smallCraftArmorType);
  const smallCraftArmorTechBase = useAerospaceStore(
    (s) => s.smallCraftArmorTechBase,
  );
  const structuralIntegrity = useAerospaceStore((s) => s.structuralIntegrity);
  const motionType = useAerospaceStore((s) => s.motionType);
  const techBase = useAerospaceStore((s) => s.techBase);
  const craftArmor = useMemo(
    () =>
      subType === AerospaceSubType.SMALL_CRAFT
        ? smallCraftArmor({
            tonnage,
            armorType,
            armorTonnage,
            smallCraftArmorType,
            smallCraftArmorTechBase,
            structuralIntegrity,
            motionType,
            techBase,
          })
        : undefined,
    [
      subType,
      tonnage,
      armorType,
      armorTonnage,
      smallCraftArmorType,
      smallCraftArmorTechBase,
      structuralIntegrity,
      motionType,
      techBase,
    ],
  );
  const fighterLimits = useMemo(
    () =>
      subType !== AerospaceSubType.SMALL_CRAFT && !isFixedWingSupport
        ? fighterArmor({
            tonnage,
            conventional: subType === AerospaceSubType.CONVENTIONAL_FIGHTER,
            armorType,
            armorTonnage,
          })
        : undefined,
    [subType, isFixedWingSupport, tonnage, armorType, armorTonnage],
  );
  const fwsFigures = useMemo(
    () => (fwsState ? getFwsArmorEditorFigures(fwsState) : undefined),
    [fwsState],
  );

  // Get actions
  const setArmorType = useAerospaceStore((s) => s.setArmorType);
  const setSupportRating = useAerospaceStore((s) => s.setSupportRating);
  const setArmorTonnage = useAerospaceStore((s) => s.setArmorTonnage);
  const setArcArmor = useAerospaceStore((s) => s.setArcArmor);
  const autoAllocate = useAerospaceArmorAutoAllocate();
  const clearAllArmor = useAerospaceStore((s) => s.clearAllArmor);

  // Calculate derived values
  const allocatedPoints = useMemo(
    () => getTotalAerospaceArmor(armorAllocation),
    [armorAllocation],
  );
  const fwsView = useMemo(
    () =>
      fwsState && fwsFigures
        ? buildFwsArmorTabViewModel(fwsState, fwsFigures, allocatedPoints)
        : undefined,
    [fwsState, fwsFigures, allocatedPoints],
  );

  // Only support craft have neither; their figures come from `fwsView`.
  const limits = craftArmor ?? fighterLimits;
  const pointsPerTon = limits?.pointsPerTon ?? Number.NaN;
  const availablePoints =
    (fwsView ? fwsView.availablePoints : limits?.availablePoints) ?? Number.NaN;
  const fwsMaxTonnage = fwsView?.canEditTonnage
    ? fwsFigures?.maximumTonnage
    : undefined;
  const maxUsefulTonnage =
    (fwsView ? fwsMaxTonnage : limits?.maximumTonnage) ?? Number.NaN;

  const unallocatedPoints = fwsView
    ? fwsView.unallocatedPoints
    : availablePoints - allocatedPoints;

  const hasPoints = fwsView
    ? fwsView.hasAvailablePoints
    : Number.isFinite(availablePoints);
  const canEditTonnage = fwsView ? fwsView.canEditTonnage : true;
  const canMaximize = fwsView
    ? fwsView.canMaximize
    : isValidWeight(maxUsefulTonnage);
  const canAutoAllocate = fwsView
    ? fwsView.canAutoAllocate
    : hasPoints && availablePoints > 0;

  // Handlers
  const handleArmorTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      if (isFixedWingSupport) {
        const parsed = parseFwsArmorTypeSelection(e.target.value);
        if (parsed.kind === 'preserve') return;
        if (parsed.kind === 'bar') {
          setSupportRating('barMaterialRating', parsed.rating);
          setSupportRating('barRating', parsed.rating);
          return;
        }
        setArmorType(parsed.armorType);
        return;
      }
      setArmorType(e.target.value as ArmorTypeEnum);
    },
    [isFixedWingSupport, setArmorType, setSupportRating],
  );

  const handleArmorTechRatingChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setSupportRating(
        'armorTechRating',
        e.target.value === '' ? undefined : Number(e.target.value),
      );
    },
    [setSupportRating],
  );

  const handleArcArmorChange = useCallback(
    (arc: AerospaceLocation, points: number) => {
      if (!Number.isFinite(points)) return;
      const max = maxArcArmorPointsForLocation(arc, tonnage, subType);
      const clamped = Math.max(
        0,
        max === null ? points : Math.min(max, points),
      );
      setArcArmor(arc, clamped);
    },
    [setArcArmor, tonnage, subType],
  );

  const armorInput = useArmorTonnageInput(
    armorTonnage,
    setArmorTonnage,
    canEditTonnage ? maxUsefulTonnage : Number.NaN,
    fwsView?.isSmallFws ? { unit: 'kg' } : undefined,
  );

  const handleAutoAllocate = useCallback(() => {
    if (readOnly || !canAutoAllocate) return;
    autoAllocate();
  }, [readOnly, canAutoAllocate, autoAllocate]);

  const handleMaximizeArmor = useCallback(() => {
    if (readOnly || !canMaximize || !Number.isFinite(maxUsefulTonnage)) return;
    setArmorTonnage(maxUsefulTonnage);
  }, [readOnly, canMaximize, setArmorTonnage, maxUsefulTonnage]);

  const tonnageInputMax = fwsView
    ? fwsView.inputMax
    : Number.isFinite(maxUsefulTonnage)
      ? maxUsefulTonnage
      : undefined;
  const allocatedIsNegative =
    (hasPoints && allocatedPoints > availablePoints) ||
    (fwsView !== undefined && fwsView.overLimitPoints > 0);

  return (
    <div
      className={`${cs.panel.main} ${className}`}
      data-testid="aerospace-armor-tab"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Armor Configuration Section */}
        <section data-testid="aerospace-armor-config-section">
          <h3 className={cs.text.sectionTitle}>Armor Configuration</h3>

          <AerospaceArmorConfigFields
            unavailableId={unavailableId}
            readOnly={readOnly}
            armorType={armorType}
            smallCraftArmorType={smallCraftArmorType}
            armorTechRating={armorTechRating}
            defaultArmorTypeOptions={ARMOR_TYPE_OPTIONS}
            fwsView={fwsView}
            armorInput={armorInput}
            tonnageInputMax={tonnageInputMax}
            maxUsefulTonnage={maxUsefulTonnage}
            canEditTonnage={canEditTonnage}
            onArmorTypeChange={handleArmorTypeChange}
            onArmorTechRatingChange={handleArmorTechRatingChange}
          />

          {/* Points Summary */}
          <AerospaceArmorSummary
            fwsView={fwsView}
            hasPoints={hasPoints}
            availablePoints={availablePoints}
            allocatedPoints={allocatedPoints}
            unallocatedPoints={unallocatedPoints}
            pointsPerTon={pointsPerTon}
            allocatedIsNegative={allocatedIsNegative}
            unavailableId={unavailableId}
          />

          <ArmorActions
            onAutoAllocate={handleAutoAllocate}
            onMaximize={handleMaximizeArmor}
            onClear={clearAllArmor}
            canAutoAllocate={canAutoAllocate}
            canMaximize={canMaximize}
            offReason={
              fwsView?.unavailableReason
                ? { id: unavailableId }
                : { text: 'Raise the armor weight to get points to allocate.' }
            }
            readOnly={readOnly}
            testIds={{
              autoAllocate: 'aerospace-armor-auto-allocate',
              maximize: 'aerospace-armor-maximize',
              clear: 'aerospace-armor-clear',
            }}
          />
        </section>

        {/* Arc Allocation Section, with the diagram under it */}
        <div>
          <AerospaceArcAllocationSection
            subType={subType}
            tonnage={tonnage}
            armorAllocation={armorAllocation}
            readOnly={readOnly}
            onArcArmorChange={handleArcArmorChange}
          />
          <AerospaceArmorDiagram className="mt-4" />
        </div>
      </div>
    </div>
  );
}
