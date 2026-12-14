/**
 * Aerospace Status Bar Component
 *
 * Displays key aerospace statistics in a compact bar format.
 * Shows tonnage, thrust, fuel, armor, and heat tracking.
 *
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 4.4
 */

import React, { useMemo } from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { computeAerospaceBVFromState } from '@/utils/construction/aerospace/aerospaceStateBVProjection';
import {
  computeAerospaceEditorMass,
  describeAerospaceMassUnavailableHint,
} from '@/utils/construction/aerospace/editorMass';
import { calculateHeatDissipation } from '@/utils/construction/heatSinkCalculations';
import { ceilSupportWeight } from '@/utils/construction/vehicle/supportRounding';
import { formatTons } from '@/utils/formatting';
import { isValidWeight } from '@/utils/physical/weightUtils';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import {
  formatKilograms,
  formatNativeUnitMass,
  getNativeMassLabel,
  usesSmallSupportKilogramReadout,
} from '../shared/unitMassFormatting';
import { StatusItem, type StatusLevel } from '../tabs/StatusItem';
import { useAerospaceArmorBudget } from './useAerospaceArmorBudget';
import { useStableAerospaceBVInput } from './useAerospaceRecordSheetUnit';

// =============================================================================
// Types
// =============================================================================

interface AerospaceStatusBarProps {
  className?: string;
  compact?: boolean;
}

// =============================================================================
// Main Component
// =============================================================================

export function AerospaceStatusBar({
  className = '',
  compact = false,
}: AerospaceStatusBarProps): React.ReactElement {
  // Subscribe to the live store snapshot so computeAerospaceEditorMass always
  // receives every typed source fact without a drift-prone manual selector list.
  const state = useAerospaceStore((s) => s);
  const {
    tonnage,
    safeThrust,
    maxThrust,
    // Hard-cutover policy (PR2 cluster K): the legacy `fuel` field was
    // removed in favor of computed `fuelPoints` (fuelTons × points/ton).
    fuelPoints: fuel,
    structuralIntegrity,
    heatSinks,
    doubleHeatSinks,
    equipment,
    isFixedWingSupport,
    weightClass,
  } = state;

  // Live construction mass via single pinned-Java owner (aerospace/sourceMass.ts)
  const massResult = useMemo(() => computeAerospaceEditorMass(state), [state]);

  // Live armor budget via single family-aware owner hook (smallCraft / FWS / fighter)
  const armorBudget = useAerospaceArmorBudget(state);

  // Heat dissipation
  const heatDissipation = calculateHeatDissipation(
    doubleHeatSinks ? HeatSinkType.DOUBLE_IS : HeatSinkType.SINGLE,
    heatSinks,
  );

  // Live BV breakdown via single shared aerospace BV projection owner
  const bvInput = useStableAerospaceBVInput(state);
  const bv = useMemo(() => computeAerospaceBVFromState(bvInput), [bvInput]);

  // Locate the highest-contribution arc for status-bar display
  const primaryArcLabel = useMemo(() => {
    if (!bv.primaryArc) return '—';
    const labels: Record<string, string> = {
      Nose: 'Nose',
      LeftWing: 'L Wing',
      RightWing: 'R Wing',
      LeftSide: 'L Side',
      RightSide: 'R Side',
      Aft: 'Aft',
    };
    return labels[bv.primaryArc] ?? bv.primaryArc;
  }, [bv.primaryArc]);

  // Small FWS (< 5 t) measures finished capacity in whole kilograms with pinned
  // kg charge ceiling before comparing (`EntityWeightClass.java:76`,
  // `RoundWeight.java:84-88`, `TestSupportVehicle.java:756-765`,
  // `FixedWingSupport.java:57,131-133` at MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`);
  // >= 5 t FWS and non-FWS aerospace keep local 0.01 t (with 0.25 t non-FWS
  // allowance per `TestEntity.java:147-156,1083`, `TestXMLOption.java:54-55`).
  const kilogramStandard = usesSmallSupportKilogramReadout({
    tonnage,
    isFixedWingSupport,
    sourceUnitType: massResult.document?.unitType,
  });
  const assessedUsed =
    massResult.available && kilogramStandard && isValidWeight(massResult.used)
      ? ceilSupportWeight(massResult.used, tonnage)
      : massResult.available
        ? massResult.used
        : Number.NaN;
  const weightAssessment = massResult.available
    ? assessUnitWeight(assessedUsed, tonnage, {
        sourceUnitType: massResult.document.unitType,
        isFixedWingSupport,
      })
    : null;
  const massKnown =
    weightAssessment !== null &&
    Number.isFinite(weightAssessment.remaining) &&
    Number.isFinite(weightAssessment.allocated) &&
    Number.isFinite(weightAssessment.design);
  const allowedExcess =
    massKnown && !weightAssessment.overweight && weightAssessment.remaining < 0;
  const weightStatus: StatusLevel = !massKnown
    ? 'warning'
    : weightAssessment.overweight
      ? 'error'
      : allowedExcess
        ? 'warning'
        : weightAssessment.remaining === 0
          ? 'success'
          : 'normal';
  const designMassLabel = getNativeMassLabel(kilogramStandard);
  const designMassText = formatNativeUnitMass(tonnage, { kilogramStandard });
  const formatBalanceMass = (tons: number): string =>
    kilogramStandard ? formatKilograms(tons) : formatTons(tons);
  const weightValue = massKnown
    ? formatBalanceMass(weightAssessment.remaining)
    : !massResult.available && massResult.status === 'incomplete'
      ? 'Incomplete'
      : 'Unavailable';
  const weightSubValue = massKnown
    ? `${formatBalanceMass(weightAssessment.allocated)} used`
    : !massResult.available
      ? describeAerospaceMassUnavailableHint(massResult)
      : 'Mass unavailable';
  const weightTitle = massKnown
    ? allowedExcess
      ? `${formatBalanceMass(weightAssessment.allocated)} of ${formatBalanceMass(weightAssessment.design)} used (within ${formatBalanceMass(weightAssessment.limit)} limit; ${massResult.verifier})`
      : `${formatBalanceMass(weightAssessment.allocated)} of ${formatBalanceMass(weightAssessment.design)} used (${massResult.verifier})`
    : !massResult.available
      ? massResult.reason
      : 'Mass unavailable';
  const compactWeightText = massKnown
    ? `${formatBalanceMass(weightAssessment.remaining)} free`
    : !massResult.available && massResult.status === 'incomplete'
      ? 'Mass incomplete'
      : 'Mass unavailable';
  const compactWeightClass =
    weightStatus === 'error'
      ? 'text-red-400'
      : weightStatus === 'warning'
        ? 'text-warning'
        : 'text-text-theme-secondary';
  const armorStatus: StatusLevel =
    armorBudget.overCapPoints > 0
      ? 'error'
      : armorBudget.unallocatedPoints === undefined
        ? 'warning'
        : armorBudget.unallocatedPoints < 0
          ? 'error'
          : armorBudget.unallocatedPoints > 0
            ? 'warning'
            : 'success';
  const armorSubValue =
    armorBudget.unallocatedPoints !== undefined
      ? armorBudget.unallocatedPoints !== 0
        ? `${armorBudget.unallocatedPoints > 0 ? '+' : ''}${armorBudget.unallocatedPoints}`
        : 'allocated'
      : armorBudget.overCapPoints > 0
        ? 'over max'
        : '—';
  const armorTitle =
    armorBudget.unallocatedPoints !== undefined
      ? armorBudget.maximumPoints !== undefined
        ? `${armorBudget.allocatedPoints} of ${armorBudget.availablePoints} available (${armorBudget.maximumPoints} max)`
        : `${armorBudget.allocatedPoints} of ${armorBudget.availablePoints} available`
      : armorBudget.overCapPoints > 0 && armorBudget.maximumPoints !== undefined
        ? `${armorBudget.allocatedPoints} of ${armorBudget.maximumPoints} max armor points (over max by ${armorBudget.overCapPoints}); ${armorBudget.unavailableReason ?? 'Armor budget unavailable'}`
        : armorBudget.maximumPoints !== undefined
          ? `${armorBudget.allocatedPoints} of ${armorBudget.maximumPoints} max armor points; ${armorBudget.unavailableReason ?? 'Armor budget unavailable'}`
          : (armorBudget.unavailableReason ?? 'Armor budget unavailable');

  if (compact) {
    return (
      <div
        className={`bg-surface-base border-border-theme-subtle flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs ${className}`}
      >
        <span className="text-text-theme-primary font-medium">
          {designMassText} · {weightClass}
        </span>
        <span className="text-text-theme-secondary">
          {safeThrust}/{maxThrust} Thrust
        </span>
        <span className="text-text-theme-secondary">{fuel} Fuel</span>
        <span
          className={
            armorStatus === 'error'
              ? 'text-red-400'
              : armorStatus === 'warning'
                ? 'text-warning'
                : 'text-text-theme-secondary'
          }
          title={armorTitle}
        >
          {armorBudget.allocatedPoints} armor
        </span>
        <span className={compactWeightClass} title={weightTitle}>
          {compactWeightText}
        </span>
        <span className="text-text-theme-primary font-medium">
          BV {bv.final}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`bg-surface-base border-border-theme-subtle flex items-center justify-between border-b ${className}`}
    >
      {/* Design Mass & Weight Class */}
      <StatusItem
        label={designMassLabel}
        value={designMassText}
        subValue={weightClass}
      />

      {/* Weight Available */}
      <StatusItem
        label="Weight Free"
        value={weightValue}
        subValue={weightSubValue}
        status={weightStatus}
        title={weightTitle}
      />

      {/* Thrust */}
      <StatusItem
        label="Thrust"
        value={`${safeThrust}/${maxThrust}`}
        subValue="Safe/Max"
      />

      {/* Fuel */}
      <StatusItem label="Fuel" value={fuel} subValue="points" />

      {/* Structural Integrity */}
      <StatusItem label="SI" value={structuralIntegrity} />

      {/* Armor */}
      <StatusItem
        label="Armor"
        value={armorBudget.allocatedPoints}
        subValue={armorSubValue}
        status={armorStatus}
        title={armorTitle}
      />

      {/* Heat */}
      <StatusItem
        label="Heat"
        value={heatDissipation}
        subValue={doubleHeatSinks ? 'DHS' : 'SHS'}
      />

      {/* Equipment Count */}
      <StatusItem label="Equipment" value={equipment.length} subValue="items" />

      {/* Battle Value */}
      <StatusItem
        label="Battle Value"
        value={bv.final}
        subValue={`D ${Math.round(bv.defensive)} / O ${Math.round(bv.offensive)}`}
      />

      {/* Primary Arc */}
      <StatusItem
        label="Primary Arc"
        value={primaryArcLabel}
        subValue={`SF ×${bv.speedFactor.toFixed(2)}`}
      />
    </div>
  );
}

export default AerospaceStatusBar;
