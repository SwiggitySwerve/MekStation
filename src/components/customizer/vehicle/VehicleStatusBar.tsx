/**
 * Vehicle Status Bar Component
 *
 * Displays key vehicle statistics in a compact bar format.
 * Shows tonnage allocation, movement points, armor coverage, and validation status.
 *
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 3.6
 */

import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { resolveCatalogMountedEquipment } from '@/services/equipment/catalogMountedEquipment';
import { useVehicleStore, type VehicleStore } from '@/stores/useVehicleStore';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  TurretType,
  type IVehicleAllowanceSourceContext,
} from '@/types/unit/VehicleInterfaces';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import {
  getVehicleArmorEditorFigures,
  selectVehicleBarMaterialRating,
} from '@/utils/construction/vehicle/editorArmor';
import { projectEditorVehicleSourceRuleInput } from '@/utils/construction/vehicle/editorSourceRules';
import { computeFlankMP } from '@/utils/construction/vehicle/engine';
import {
  computeVehicleBVFromState,
  selectVehicleBVState,
} from '@/utils/construction/vehicle/vehicleBVAdapter';
import { validateVehicleConstruction } from '@/utils/construction/vehicle/vehicleValidation';
import { resolveVehicleChargedWeight } from '@/utils/construction/vehicle/weightComposition';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import {
  formatNativeUnitMass,
  formatOptionalNativeKilograms,
  getNativeMassLabel,
  usesSmallSupportKilogramReadout,
} from '../shared/unitMassFormatting';
import {
  EQUIPMENT_DATA_UNAVAILABLE_TEXT,
  getBattleValueReadout,
  getEquipmentDataUnavailableReason,
} from '../shared/unitStatStatus';
import { StatusItem, type StatusLevel } from '../tabs/StatusItem';
import { VehicleBVBreakdownDialog } from './VehicleBVBreakdownDialog';
import {
  computeVehicleWeightBreakdown,
  formatVehicleWeight,
  formatVehicleWeightHint,
  formatWeightFreePercent,
  getVehicleWeightStatus,
  type VehicleWeightBreakdown,
} from './VehicleStatusBar.utils';

// =============================================================================
// Types
// =============================================================================

interface VehicleStatusBarProps {
  /** Additional CSS classes */
  className?: string;
  /** Compact mode for smaller displays */
  compact?: boolean;
}
type VehicleBvBreakdown = ReturnType<typeof computeVehicleBVFromState>;
type VehicleValidation = ReturnType<typeof validateVehicleConstruction>;

type VehicleStatusStoreState = Pick<
  VehicleStore,
  | 'unitType'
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
> & {
  readonly barMaterialRating?: number;
};

// =============================================================================
// Helper Functions
// =============================================================================

const MOTION_LABELS: Record<GroundMotionType, string> = {
  [GroundMotionType.TRACKED]: 'TRK',
  [GroundMotionType.WHEELED]: 'WHL',
  [GroundMotionType.HOVER]: 'HVR',
  [GroundMotionType.VTOL]: 'VTOL',
  [GroundMotionType.NAVAL]: 'NAV',
  [GroundMotionType.HYDROFOIL]: 'HYD',
  [GroundMotionType.SUBMARINE]: 'SUB',
  [GroundMotionType.WIGE]: 'WiGE',
  [GroundMotionType.RAIL]: 'RAIL',
  [GroundMotionType.MAGLEV]: 'MAG',
};

function getArmorStatus(unallocatedArmor: number): StatusLevel {
  if (!Number.isFinite(unallocatedArmor) || unallocatedArmor < 0) {
    return 'error';
  }
  if (unallocatedArmor > 0) return 'warning';
  return 'success';
}

function getCompactStatusClass(status: StatusLevel): string {
  if (status === 'error') return 'text-red-400';
  if (status === 'warning') return 'text-warning';
  return 'text-text-theme-secondary';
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
): { allocated: number; unallocated: number } {
  const figures = getVehicleArmorEditorFigures({
    ...state,
    profile: getVehicleArmorProfile(state),
  });
  return {
    allocated: figures.allocatedPoints,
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
    barMaterialRating: selectVehicleBarMaterialRating(state),
    armorTechRating: state.armorTechRating,
    isTrailer: state.isTrailer,
    techBaseMode: state.techBaseMode,
    chassisTechBase: state.chassisTechBase,
    powerAmpWeight: state.powerAmpWeight,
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

  // @spec openspec/changes/add-vehicle-battle-value/specs/vehicle-unit-system/spec.md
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
  const remainingWeight =
    weightAssessment !== null && Number.isFinite(weightAssessment.remaining)
      ? weightAssessment.remaining
      : null;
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
  const designMassLabel = getNativeMassLabel(kilogramStandard);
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
  const validationStatus: StatusLevel = validationResult.isValid
    ? 'success'
    : validationResult.errors.length
      ? 'error'
      : 'warning';
  return {
    ...storeState,
    armorStats,
    armorStatus: getArmorStatus(armorStats.unallocated),
    bvBreakdown,
    catalogFailed,
    catalogErrorMessage: catalogError?.message,
    designMassLabel,
    designMassText,
    flankMP: computeFlankMP(storeState.cruiseMP),
    motionLabel: MOTION_LABELS[storeState.motionType],
    validationResult,
    validationStatus,
    validationText: validationResult.isValid
      ? 'OK'
      : validationResult.errors.length
        ? `${validationResult.errors.length} err`
        : massUnavailable
          ? EQUIPMENT_DATA_UNAVAILABLE_TEXT
          : massPending
            ? 'Loading'
            : 'Incomplete',
    validationHint: validationResult.isValid
      ? 'passes'
      : (validationResult.errors[0]?.ruleId ??
        (massUnavailable
          ? getEquipmentDataUnavailableReason(catalogError?.message)
          : 'Mass unavailable')),
    weightText: formatVehicleWeight(
      remainingWeight,
      massPending,
      massUnavailable,
      kilogramStandard,
    ),
    weightFreePercent: formatWeightFreePercent(
      remainingWeight,
      weightAssessment?.design ?? tonnage,
    ),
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
    weightStatus: getVehicleWeightStatus(weightAssessment),
  };
}

// =============================================================================
// Main Component
// =============================================================================

/**
 * Compact status bar showing vehicle statistics
 */
export function VehicleStatusBar({
  className = '',
  compact = false,
}: VehicleStatusBarProps): React.ReactElement {
  const storeState = useVehicleStore(useShallow(selectVehicleStatusState));
  const viewState = useVehicleStatusViewState(storeState);
  const [bvDialogOpen, setBvDialogOpen] = useState(false);
  const {
    armorStats,
    armorStatus,
    bvBreakdown,
    catalogFailed,
    catalogErrorMessage,
    cruiseMP,
    designMassLabel,
    designMassText,
    equipment,
    flankMP,
    turret,
    validationText,
    validationHint,
    validationStatus,
    weightText,
    weightFreePercent,
    weightTitle,
    turretMountedText,
    weightStatus,
  } = viewState;
  const bvReadout = getBattleValueReadout(
    bvBreakdown?.final,
    catalogFailed,
    catalogErrorMessage,
  );

  // Run full VAL-VEHICLE-* validation — result surfaced in status bar
  if (compact) {
    return (
      <div
        className={`bg-surface-base border-border-theme-subtle flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs ${className}`}
      >
        <span className="text-text-theme-primary font-medium">
          {designMassText} {viewState.motionLabel}
        </span>
        <span className="text-text-theme-secondary">
          {cruiseMP}/{flankMP} MP
        </span>
        <span className={getCompactStatusClass(armorStatus)}>
          {armorStats.allocated} armor
        </span>
        <span
          className={getCompactStatusClass(weightStatus)}
          title={weightTitle}
        >
          {weightText} free
        </span>
        {bvBreakdown ? (
          <span
            className="text-text-theme-primary font-medium"
            title="Battle Value"
          >
            BV {bvReadout.text}
          </span>
        ) : bvReadout.unavailableReason ? (
          <span className="text-warning font-medium" title={bvReadout.detail}>
            BV {bvReadout.text}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={`bg-surface-base border-border-theme-subtle flex items-center justify-between border-b ${className}`}
    >
      <StatusItem
        label={designMassLabel}
        value={designMassText}
        subValue={viewState.motionLabel}
      />

      <StatusItem
        label="Weight Free"
        value={weightText}
        subValue={weightFreePercent}
        status={weightStatus}
        title={weightTitle}
      />

      <StatusItem
        label="Movement"
        value={`${cruiseMP}/${flankMP}`}
        subValue="Cruise/Flank"
      />

      <StatusItem
        label="Armor"
        value={armorStats.allocated}
        subValue={
          !Number.isFinite(armorStats.unallocated)
            ? '—'
            : armorStats.unallocated !== 0
              ? `${armorStats.unallocated > 0 ? '+' : ''}${armorStats.unallocated} unalloc`
              : 'allocated'
        }
        status={armorStatus}
      />

      {turret && (
        <StatusItem
          label="Turret"
          value={turretMountedText}
          subValue="mounted"
          status={weightStatus}
        />
      )}

      <StatusItem label="Equipment" value={equipment.length} subValue="items" />

      {/* Battle Value — final + defensive/offensive split; click opens dialog */}
      {bvBreakdown ? (
        <button
          type="button"
          onClick={() => setBvDialogOpen(true)}
          className="hover:bg-surface-hover focus:ring-accent-theme/40 rounded transition focus:ring-2 focus:outline-none"
          aria-label="Show Battle Value breakdown"
          data-testid="vehicle-bv-status-item"
        >
          <StatusItem
            label="BV"
            value={bvReadout.text}
            subValue={`${Math.round(bvBreakdown.defensive)}D / ${Math.round(bvBreakdown.offensive)}O`}
          />
        </button>
      ) : bvReadout.unavailableReason ? (
        <StatusItem
          label="BV"
          value={bvReadout.text}
          subValue={bvReadout.unavailableReason}
          status={bvReadout.status}
        />
      ) : null}

      <StatusItem
        label="Valid"
        value={validationText}
        subValue={validationHint}
        status={validationStatus}
      />

      {bvDialogOpen && bvBreakdown && (
        <VehicleBVBreakdownDialog
          breakdown={bvBreakdown}
          onClose={() => setBvDialogOpen(false)}
        />
      )}
    </div>
  );
}

export default VehicleStatusBar;
