/**
 * Vehicle Status Bar Component
 *
 * Displays key vehicle statistics in a compact bar format.
 * Shows tonnage allocation, movement points, armor coverage, and validation status.
 */

import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import type { CustomizerTabId } from '@/hooks/useCustomizerRouter';

import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { resolveCatalogMountedEquipment } from '@/services/equipment/catalogMountedEquipment';
import { useVehicleStore, type VehicleStore } from '@/stores/useVehicleStore';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  TurretType,
  type IVehicleAllowanceSourceContext,
} from '@/types/unit/VehicleInterfaces';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import { getVehicleArmorEditorFigures } from '@/utils/construction/vehicle/editorArmor';
import { projectEditorVehicleSourceRuleInput } from '@/utils/construction/vehicle/editorSourceRules';
import { computeFlankMP } from '@/utils/construction/vehicle/engine';
import {
  computeVehicleBVFromState,
  selectVehicleBVState,
} from '@/utils/construction/vehicle/vehicleBVAdapter';
import { validateVehicleConstruction } from '@/utils/construction/vehicle/vehicleValidation';
import { resolveVehicleChargedWeight } from '@/utils/construction/vehicle/weightComposition';
import {
  computeVehicleWeightBreakdown,
  type VehicleWeightBreakdown,
} from '@/utils/construction/vehicle/weightComposition';
import { plural } from '@/utils/formatting/plural';
import {
  formatNativeUnitMass,
  formatOptionalNativeKilograms,
  usesSmallSupportKilogramReadout,
} from '@/utils/physical/unitMassFormatting';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import { BuildStatusChip } from '../shared/BuildStatusChip';
import { getBuildStatusSummary } from '../shared/buildStatusSummary';
import {
  EQUIPMENT_DATA_UNAVAILABLE_TEXT,
  getBattleValueReadout,
  getEquipmentDataUnavailableReason,
} from '../shared/unitStatStatus';
import { useBuildStatusPanel } from '../shared/useBuildStatusPanel';
import {
  budgetText,
  StatusItem,
  UnitStatusBar,
  type StatusLevel,
} from '../tabs/StatusItem';
import { VehicleBVBreakdownDialog } from './VehicleBVBreakdownDialog';
import {
  VehicleChecksContext,
  vehicleCheckIssues,
} from './vehicleCheckFeedback';
import { VehicleChecksDialog } from './VehicleChecksDialog';
import {
  formatVehicleWeight,
  formatVehicleWeightHint,
  getVehicleWeightStatus,
} from './VehicleStatusBar.utils';

// =============================================================================
// Types
// =============================================================================

interface VehicleStatusBarProps {
  /** Additional CSS classes */
  className?: string;
  /** The section tabs, given the checks button that ends their row. */
  sectionBar?: (checks: React.ReactNode) => React.ReactNode;
  onNavigate?: (tabId: CustomizerTabId) => void;
}
type VehicleBvBreakdown = ReturnType<typeof computeVehicleBVFromState>;
type VehicleValidation = ReturnType<typeof validateVehicleConstruction>;

type VehicleStatusStoreState = Pick<
  VehicleStore,
  | 'unitType'
  | 'name'
  | 'techBase'
  | 'transporters'
  | 'fuelTonnage'
  | 'year'
  | 'hasEnvironmentalSealing'
  | 'hasFlotationHull'
  | 'hasNoControlSystems'
  | 'tonnage'
  | 'motionType'
  | 'cruiseMP'
  | 'jumpMP'
  | 'engineType'
  | 'engineRating'
  | 'engineTechRating'
  | 'structuralTechRating'
  | 'isOmni'
  | keyof IVehicleAllowanceSourceContext
  | 'armorType'
  | 'armorTonnage'
  | 'usesBarArmor'
  | 'armorTechRating'
  | 'armorAllocation'
  | 'turret'
  | 'secondaryTurret'
  | 'barRating'
  | 'equipment'
  | 'isTrailer'
  | 'techBaseMode'
  | 'chassisTechBase'
  | 'structureType'
  | 'powerAmpWeight'
  | 'rulesLevel'
> & {
  readonly barMaterialRating?: number;
};

// =============================================================================
// Helper Functions
// =============================================================================

function getArmorStatus(unallocatedArmor: number): StatusLevel {
  if (!Number.isFinite(unallocatedArmor) || unallocatedArmor < 0) {
    return 'error';
  }
  if (unallocatedArmor > 0) return 'warning';
  return 'success';
}

export function calculateWeightBreakdown(
  state: Pick<
    VehicleStatusStoreState,
    | 'unitType'
    | 'techBase'
    | 'transporters'
    | 'fuelTonnage'
    | 'year'
    | 'hasNoControlSystems'
    | 'tonnage'
    | 'motionType'
    | 'engineRating'
    | 'engineType'
    | 'engineTechRating'
    | 'structuralTechRating'
    | 'isOmni'
    | keyof IVehicleAllowanceSourceContext
    | 'cruiseMP'
    | 'structureType'
    | 'armorTonnage'
    | 'armorType'
    | 'equipment'
    | 'turret'
    | 'secondaryTurret'
    | 'powerAmpWeight'
  >,
  catalogReady: boolean,
): VehicleWeightBreakdown {
  // Before catalog readiness, mounted definitions remain unresolved.
  return computeVehicleWeightBreakdown(state, (equipmentId, isAmmo) =>
    resolveCatalogMountedEquipment(equipmentId, isAmmo, catalogReady),
  );
}

function calculateArmorStats(
  state: Pick<
    VehicleStatusStoreState,
    | 'tonnage'
    | 'unitType'
    | 'motionType'
    | 'usesBarArmor'
    | 'armorTechRating'
    | 'barRating'
    | 'barMaterialRating'
    | 'armorType'
    | 'armorTonnage'
    | 'armorAllocation'
    | 'turret'
    | 'secondaryTurret'
  >,
): {
  allocated: number;
  available: number;
  maximum: number;
  unallocated: number;
} {
  const figures = getVehicleArmorEditorFigures({
    ...state,
    profile: getVehicleArmorProfile(state),
  });
  return {
    allocated: figures.allocatedPoints,
    available: figures.availablePoints,
    maximum: figures.maxTotalArmor,
    unallocated: figures.unallocatedPoints,
  };
}

function computeBvBreakdown(
  state: VehicleStatusStoreState,
): VehicleBvBreakdown | null {
  try {
    return computeVehicleBVFromState(state);
  } catch {
    return null;
  }
}

/** The status bar's validation of current store facts (exported for its tests). */
export function validateStatusBarState(
  state: Pick<
    VehicleStatusStoreState,
    | 'unitType'
    | 'hasNoControlSystems'
    | 'tonnage'
    | 'motionType'
    | 'engineType'
    | 'engineTechRating'
    | 'structuralTechRating'
    | 'cruiseMP'
    | 'jumpMP'
    | 'turret'
    | 'secondaryTurret'
    | 'isOmni'
    | keyof IVehicleAllowanceSourceContext
    | 'armorType'
    | 'armorAllocation'
    | 'structureType'
    | 'year'
    | 'techBase'
    | 'techBaseMode'
    | 'chassisTechBase'
    | 'engineRating'
    | 'equipment'
    | 'isTrailer'
    | 'transporters'
    | 'fuelTonnage'
    | 'barRating'
    | 'barMaterialRating'
    | 'usesBarArmor'
    | 'armorTechRating'
    | 'rulesLevel'
  >,
  weights: VehicleWeightBreakdown,
): VehicleValidation {
  return validateVehicleConstruction({
    // The shared source rules and total-mass rule (3.2-vd 4a-1), read from the
    // current store facts; crew is derived and is not validated.
    sourceRules: projectEditorVehicleSourceRuleInput({
      ...state,
      armorAllocation: state.armorAllocation as Record<string, number>,
    }),
    totalWeight: weights.exact,
    weightCalculationComplete: weights.isComplete,
    unitType: state.unitType,
    hasNoControlSystems: state.hasNoControlSystems,
    tonnage: state.tonnage,
    motionType: state.motionType,
    engineType: state.engineType,
    engineTechRating: state.engineTechRating,
    structuralTechRating: state.structuralTechRating,
    cruiseMP: state.cruiseMP,
    turretType: state.turret?.type ?? TurretType.NONE,
    secondaryTurretType: state.secondaryTurret?.type ?? TurretType.NONE,
    isOmni: state.isOmni,
    baseChassisFireConWeight: state.baseChassisFireConWeight,
    baseChassisSponsonPintleWeight: state.baseChassisSponsonPintleWeight,
    baseChassisTurretWeight: state.baseChassisTurretWeight,
    baseChassisSecondaryTurretWeight: state.baseChassisSecondaryTurretWeight,
    fireControlAllowanceOverloaded: weights.fireControlAllowanceOverloaded,
    turretEquipmentWeight: weights.turretEquipment,
    // Nothing declares turret structure weight; it is derived from the
    // turret's equipment, so the turret weight rule checks the derived value.
    turretStructureWeight: weights.turret,
    secondaryTurretEquipmentWeight: weights.secondaryTurretEquipment,
    secondaryTurretStructureWeight: weights.secondaryTurret,
    armorType: state.armorType,
    armorAllocation: state.armorAllocation as Record<string, number>,
    energyWeaponWeight: weights.energyWeapons,
    // Derived like the turret weight: the bar installs (and charges) the
    // amplifiers the energy weapons require.
    powerAmpWeight: weights.powerAmplifiers,
    structureType: state.structureType,
  });
}

function selectVehicleStatusState(
  state: VehicleStore,
): VehicleStatusStoreState {
  return {
    ...selectVehicleBVState(state),
    name: state.name,
    techBase: state.techBase,
    transporters: state.transporters,
    fuelTonnage: state.fuelTonnage,
    hasNoControlSystems: state.hasNoControlSystems,
    engineType: state.engineType,
    engineRating: state.engineRating,
    engineTechRating: state.engineTechRating,
    structuralTechRating: state.structuralTechRating,
    isOmni: state.isOmni,
    baseChassisFireConWeight: state.baseChassisFireConWeight,
    baseChassisSponsonPintleWeight: state.baseChassisSponsonPintleWeight,
    baseChassisTurretWeight: state.baseChassisTurretWeight,
    baseChassisSecondaryTurretWeight: state.baseChassisSecondaryTurretWeight,
    armorTonnage: state.armorTonnage,
    usesBarArmor: state.usesBarArmor,
    barMaterialRating: state.barMaterialRating,
    armorTechRating: state.armorTechRating,
    isTrailer: state.isTrailer,
    techBaseMode: state.techBaseMode,
    chassisTechBase: state.chassisTechBase,
    powerAmpWeight: state.powerAmpWeight,
    rulesLevel: state.rulesLevel,
  };
}

function useVehicleStatusViewState(storeState: VehicleStatusStoreState) {
  const { tonnage, unitType } = storeState;
  const {
    isReady: catalogReady,
    status: catalogStatus,
    error: catalogError,
  } = useEquipmentRegistry();
  const catalogFailed = catalogStatus === 'failed';

  const weightBreakdown = useMemo(
    () => calculateWeightBreakdown(storeState, catalogReady),
    [storeState, catalogReady],
  );
  const armorStats = useMemo(
    () => calculateArmorStats(storeState),
    [storeState],
  );

  const bvBreakdown = useMemo(
    () => (catalogFailed ? null : computeBvBreakdown(storeState)),
    [catalogFailed, storeState],
  );
  const validationResult = useMemo(
    () => validateStatusBarState(storeState, weightBreakdown),
    [storeState, weightBreakdown],
  );

  const chargedWeight =
    weightBreakdown.exact === null
      ? null
      : resolveVehicleChargedWeight(weightBreakdown.exact, tonnage, unitType);
  const weightAssessment =
    chargedWeight === null
      ? null
      : assessUnitWeight(chargedWeight, tonnage, {
          unitType,
          isSupportVehicle: unitType === UnitType.SUPPORT_VEHICLE,
        });
  const massPending =
    !catalogReady &&
    !catalogFailed &&
    weightBreakdown.unresolvedMountIds.length > 0;
  const massUnavailable =
    catalogFailed && weightBreakdown.unresolvedMountIds.length > 0;
  const kilogramStandard = usesSmallSupportKilogramReadout({
    tonnage,
    unitType,
  });
  const designMassText = formatNativeUnitMass(tonnage, { kilogramStandard });
  const turretMountedText =
    (kilogramStandard
      ? formatOptionalNativeKilograms(weightBreakdown.turretMounted)
      : null) ??
    formatVehicleWeight(
      weightBreakdown.turretMounted,
      massPending,
      massUnavailable,
    );
  const weightStatus = getVehicleWeightStatus(weightAssessment);
  return {
    ...storeState,
    armorStats,
    armorStatus: getArmorStatus(armorStats.unallocated),
    bvBreakdown,
    catalogFailed,
    catalogErrorMessage: catalogError?.message,
    designMassText,
    kilogramStandard,
    flankMP: computeFlankMP(storeState.cruiseMP),
    validationResult,
    checksPending: !validationResult.errors.length && !validationResult.isValid,
    validationText: validationResult.errors.length
      ? plural(validationResult.errors.length, 'error')
      : validationResult.isValid
        ? validationResult.warnings.length
          ? plural(validationResult.warnings.length, 'warning')
          : 'Ready'
        : massUnavailable
          ? EQUIPMENT_DATA_UNAVAILABLE_TEXT
          : massPending
            ? 'Loading'
            : 'Incomplete',
    /** Shown while the used weight is not known. */
    weightText: formatVehicleWeight(null, massPending, massUnavailable),
    weightTitle: formatVehicleWeightHint(
      weightAssessment,
      weightBreakdown.verifierRounded,
      {
        kilogramStandard,
        isLoading: massPending,
        isUnavailable: massUnavailable,
        unavailableReason: massUnavailable
          ? getEquipmentDataUnavailableReason(catalogError?.message)
          : undefined,
      },
    ),
    turretMountedText,
    weightBreakdown,
    weightAssessment,
    weightStatus,
  };
}

// =============================================================================
// Main Component
// =============================================================================

/**
 * Compact status bar showing vehicle statistics
 */
export function VehicleStatusBar({
  children,
  ...props
}: React.PropsWithChildren<VehicleStatusBarProps>): React.ReactElement {
  const storeState = useVehicleStore(useShallow(selectVehicleStatusState));
  const viewState = useVehicleStatusViewState(storeState);
  const issues = vehicleCheckIssues(
    viewState.validationResult,
    viewState.weightAssessment,
    viewState.kilogramStandard,
  );
  return (
    <VehicleChecksContext.Provider value={issues}>
      <VehicleReadouts {...props} viewState={viewState} />
      {children}
    </VehicleChecksContext.Provider>
  );
}

function VehicleReadouts({
  viewState,
  className = '',
  sectionBar = (checks) => checks,
  onNavigate,
}: VehicleStatusBarProps & {
  viewState: ReturnType<typeof useVehicleStatusViewState>;
}): React.ReactElement {
  const [bvDialogOpen, setBvDialogOpen] = useState(false);
  const checksPanel = useBuildStatusPanel();
  const {
    armorStats,
    armorStatus,
    bvBreakdown,
    catalogFailed,
    catalogErrorMessage,
    cruiseMP,
    designMassText,
    equipment,
    flankMP,
    turret,
    validationText,
    validationResult,
    checksPending,
    weightText,
    weightTitle,
    turretMountedText,
    weightStatus,
  } = viewState;
  const bvReadout = getBattleValueReadout(
    bvBreakdown?.final,
    catalogFailed,
    catalogErrorMessage,
  );

  const checks = (
    <>
      <BuildStatusChip
        summary={getBuildStatusSummary(
          {
            errorCount: validationResult.errors.length,
            warningCount: validationResult.warnings.length,
            infoCount: 0,
          },
          [],
        )}
        pendingText={checksPending ? validationText : undefined}
        aria-label={`Review vehicle checks, ${validationText}`}
        title={
          validationResult.errors[0]?.message ??
          validationResult.warnings[0] ??
          weightTitle
        }
        data-vehicle-checks
        ref={checksPanel.trigger}
        aria-expanded={checksPanel.open}
        aria-controls={checksPanel.open ? checksPanel.panelProps.id : undefined}
        onClick={checksPanel.toggle}
      />
      {checksPanel.open && (
        <VehicleChecksDialog
          result={validationResult}
          weights={viewState.weightBreakdown}
          weightTitle={weightTitle}
          kilogramStandard={viewState.kilogramStandard}
          panel={checksPanel}
          unitName={viewState.name}
          onNavigate={onNavigate}
        />
      )}
    </>
  );

  const battleValue = bvBreakdown ? (
    <>
      <button
        type="button"
        onClick={() => setBvDialogOpen(true)}
        className="hover:bg-surface-raised focus:ring-accent rounded-control min-h-11 !p-0 transition focus:ring-2 focus:outline-none"
        aria-label="Show Battle Value breakdown"
        data-testid="vehicle-bv-status-item"
      >
        <StatusItem
          label="BV"
          value={bvReadout.text}
          subValue={`${Math.round(bvBreakdown.defensive)}D / ${Math.round(bvBreakdown.offensive)}O`}
        />
      </button>
      {bvDialogOpen && (
        <VehicleBVBreakdownDialog
          breakdown={bvBreakdown}
          onClose={() => setBvDialogOpen(false)}
        />
      )}
    </>
  ) : bvReadout.unavailableReason ? (
    <StatusItem
      label="BV"
      value={bvReadout.text}
      subValue={bvReadout.unavailableReason}
      status={bvReadout.status}
    />
  ) : null;

  const weight = viewState.weightAssessment;
  return (
    <>
      <UnitStatusBar className={className} testId="vehicle-status">
        <StatusItem
          label="Weight"
          {...(weight && Number.isFinite(weight.allocated)
            ? {
                ...budgetText(
                  formatVehicleWeight(
                    weight.allocated,
                    false,
                    false,
                    viewState.kilogramStandard,
                  ),
                  designMassText,
                ),
                fill: weight.allocated / weight.design,
              }
            : { value: weightText, subValue: `/ ${designMassText}` })}
          status={weightStatus}
          title={weightTitle}
        />

        <StatusItem
          label="Movement"
          value={`${cruiseMP}/${flankMP}`}
          subValue={viewState.motionType}
          title={`Cruise ${cruiseMP}, flank ${flankMP} MP`}
        />

        <StatusItem
          label="Armor"
          value={armorStats.allocated}
          subValue={
            Number.isFinite(armorStats.maximum)
              ? `/ ${armorStats.maximum}`
              : '/ —'
          }
          fill={armorStats.allocated / armorStats.maximum || 0}
          status={armorStatus}
          title={`${armorStats.allocated} of ${armorStats.available} available (${armorStats.maximum} max)`}
        />

        {turret && (
          <StatusItem
            label="Turret"
            value={turretMountedText}
            subValue="mounted"
          />
        )}

        <StatusItem
          label="Equipment"
          value={equipment.length}
          subValue="items"
        />

        {battleValue}
      </UnitStatusBar>
      {sectionBar(checks)}
    </>
  );
}
