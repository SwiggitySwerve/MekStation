/**
 * Aerospace Status Bar Component
 *
 * Displays key aerospace statistics in a compact bar format.
 * Shows tonnage, thrust, fuel, armor, and heat tracking.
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
import {
  formatKilograms,
  formatNativeUnitMass,
  usesSmallSupportKilogramReadout,
} from '@/utils/physical/unitMassFormatting';
import { isValidWeight } from '@/utils/physical/weightUtils';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import { type IFamilyBuildField } from '../shared/familyBuildGuidance';
import { FamilyBuildStatus } from '../shared/FamilyBuildStatus';
import { overweightHeading } from '../shared/validationMessageFormatting';
import {
  budgetText,
  StatusItem,
  UnitStatusBar,
  type StatusLevel,
} from '../tabs/StatusItem';
import { getAerospaceBuildGuidance } from './aerospaceBuildGuidance';
import { useAerospaceArmorBudget } from './useAerospaceArmorBudget';
import { useStableAerospaceBVInput } from './useAerospaceRecordSheetUnit';
import { useAerospaceValidationErrors } from './useAerospaceValidationErrors';

// =============================================================================
// Types
// =============================================================================

interface AerospaceStatusBarProps {
  className?: string;
  /** The section tabs, given the checks button that ends their row. */
  sectionBar?: (checks: React.ReactNode) => React.ReactNode;
  /** Opens a Build Status correction's tab and focuses its control. */
  onNavigate?: (field: IFamilyBuildField) => void;
}

// =============================================================================
// Main Component
// =============================================================================

export function AerospaceStatusBar({
  className = '',
  sectionBar = (checks) => checks,
  onNavigate,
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
  const designMassText = formatNativeUnitMass(tonnage, { kilogramStandard });
  const formatBalanceMass = (tons: number): string =>
    kilogramStandard ? formatKilograms(tons) : formatTons(tons);
  const weightValue =
    !massResult.available && massResult.status === 'incomplete'
      ? 'Incomplete'
      : 'Unavailable';
  const weightHint = !massResult.available
    ? describeAerospaceMassUnavailableHint(massResult)
    : 'Mass unavailable';
  const weightTitle = massKnown
    ? allowedExcess
      ? `${formatBalanceMass(weightAssessment.allocated)} of ${formatBalanceMass(weightAssessment.design)} used (within ${formatBalanceMass(weightAssessment.limit)} limit; ${massResult.verifier})`
      : `${formatBalanceMass(weightAssessment.allocated)} of ${formatBalanceMass(weightAssessment.design)} used (${massResult.verifier})`
    : !massResult.available
      ? massResult.reason
      : 'Mass unavailable';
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

  const validationErrors = useAerospaceValidationErrors();
  const overweight =
    massKnown && weightAssessment.overweight
      ? overweightHeading(formatBalanceMass(weightAssessment.excess))
      : undefined;
  const guidance = useMemo(
    () => getAerospaceBuildGuidance(validationErrors, overweight),
    [validationErrors, overweight],
  );
  const checks = (
    <FamilyBuildStatus
      familyLabel="aerospace"
      unitName={state.name}
      issues={guidance}
      onNavigate={onNavigate}
    />
  );

  return (
    <>
      <UnitStatusBar className={className}>
        <StatusItem
          label="Weight"
          {...(massKnown
            ? {
                ...budgetText(
                  formatBalanceMass(weightAssessment.allocated),
                  designMassText,
                ),
                fill: weightAssessment.allocated / weightAssessment.design,
              }
            : { value: weightValue, subValue: weightHint })}
          status={weightStatus}
          title={`${weightClass}. ${weightTitle}`}
        />

        {/* Thrust */}
        <StatusItem
          label="Thrust"
          value={`${safeThrust}/${maxThrust}`}
          subValue="safe/max"
        />

        {/* Fuel */}
        <StatusItem label="Fuel" value={fuel} subValue="points" />

        {/* Structural Integrity */}
        <StatusItem label="SI" value={structuralIntegrity} />

        {/* Armor */}
        <StatusItem
          label="Armor"
          value={armorBudget.allocatedPoints}
          subValue={
            armorBudget.unallocatedPoints !== undefined
              ? `/ ${armorBudget.maximumPoints ?? '—'}`
              : armorBudget.overCapPoints > 0
                ? 'over max'
                : '—'
          }
          fill={
            armorBudget.maximumPoints
              ? armorBudget.allocatedPoints / armorBudget.maximumPoints
              : undefined
          }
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
        <StatusItem
          label="Equipment"
          value={equipment.length}
          subValue="items"
        />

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
      </UnitStatusBar>
      {sectionBar(checks)}
    </>
  );
}
