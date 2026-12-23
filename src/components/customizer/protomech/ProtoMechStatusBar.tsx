/**
 * ProtoMech Status Bar Component.
 *
 * Displays a compact banner with the key single-unit ProtoMech statistics plus
 * Point BV aggregation:
 *   - Single-unit design tonnage and chassis motive / ultraheavy suffix
 *   - Live single-unit construction mass remaining / used / overweight / unavailable
 *     from {@link computeProtoWeightBreakdown} and {@link assessUnitWeight}
 *     (pinned MegaMek `48fcb2f64a1b`, `RoundWeight.java:84-88`,
 *     `TestProtoMek.java:135-177`, `TestEntity.java:1011-1033,2069-2074`;
 *     MegaMekLab `62bf19360382`, `StatusBar.java:182-204`,
 *     `PMStatusBar.java:46-73`; whole-kg balance via {@link formatKilograms})
 *   - Walk / Flank / Jump MP
 *   - Total armor and internal structure allocated
 *   - Single-unit BV 2.0 from {@link calculateProtoMechBV}
 *   - Point BV from {@link calculateProtoPointBV} using live `pointSize` (1–5),
 *     never fabricating a count when missing or invalid
 *
 * @spec openspec/changes/complete-designer-journey/specs/unit-info-banner/spec.md
 * @spec openspec/specs/protomech-unit-system/spec.md
 */

import React, { useMemo } from 'react';

import { useProtoMechStore } from '@/stores/useProtoMechStore';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  ProtoChassis,
  type IProtoMechUnit,
} from '@/types/unit/ProtoMechInterfaces';
import {
  calculateProtoMechBV,
  calculateProtoPointBV,
  computeProtoWeightBreakdown,
  isProtoUltraheavyTonnage,
} from '@/utils/construction/protomech';
import { formatTons } from '@/utils/formatting';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import { type IFamilyBuildField } from '../shared/familyBuildGuidance';
import { FamilyBuildStatus } from '../shared/FamilyBuildStatus';
import { formatKilograms } from '../shared/unitMassFormatting';
import {
  StatusItem,
  UnitStatusBar,
  type StatusLevel,
} from '../tabs/StatusItem';
import { getProtoMechBuildGuidance } from './protoMechBuildGuidance';

// =============================================================================
// Constants & Types
// =============================================================================

const PROTO_MIN_POINT_SIZE = 1;
const PROTO_MAX_POINT_SIZE = 5;

interface ProtoMechStatusBarProps {
  /** Additional CSS classes */
  className?: string;
  /** Compact mode for smaller displays */
  compact?: boolean;
  /** Gunnery skill override (defaults to 4 = baseline) */
  gunnery?: number;
  /** Piloting skill override (defaults to 5 = baseline) */
  piloting?: number;
  /** Opens a Build Status correction's tab and focuses its control. */
  onNavigate?: (field: IFamilyBuildField) => void;
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Sum all per-location numeric values (armor or structure) into a total.
 * Kept local so the status bar does not depend on calculator internals.
 */
function sumByLocation(rec: unknown): number {
  if (!rec || typeof rec !== 'object') return 0;
  let total = 0;
  for (const v of Object.values(rec as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v)) total += v;
  }
  return total;
}

/**
 * Human label for a motive, with an `UHVY` suffix when the mass is ultraheavy (above 9 t,
 * PMChassisView.java:205-207). The deprecated `Ultraheavy` chassis value reads as UHVY.
 */
function chassisLabel(c: ProtoChassis, tonnage: number): string {
  const motive = c === ProtoChassis.ULTRAHEAVY ? '' : c.toUpperCase();
  return isProtoUltraheavyTonnage(tonnage) || c === ProtoChassis.ULTRAHEAVY
    ? `${motive} UHVY`.trim()
    : motive;
}

/**
 * Return the validated integer Point count (1–5), or `null` when missing or
 * invalid so callers never fabricate a default Point count.
 */
function resolvePointCount(pointSize: unknown): number | null {
  return typeof pointSize === 'number' &&
    Number.isSafeInteger(pointSize) &&
    pointSize >= PROTO_MIN_POINT_SIZE &&
    pointSize <= PROTO_MAX_POINT_SIZE
    ? pointSize
    : null;
}

// =============================================================================
// Main Component
// =============================================================================

/**
 * Compact status bar showing single-unit ProtoMech stats, live construction
 * mass balance, single-unit BV, and Point BV using live `pointSize`.
 */
export function ProtoMechStatusBar({
  className = '',
  compact = false,
  gunnery = 4,
  piloting = 5,
  onNavigate,
}: ProtoMechStatusBarProps): React.ReactElement {
  // Store slices — one hook per slice so only the relevant fields trigger
  // re-render (matches the pattern used by the other per-type status bars).
  const tonnage = useProtoMechStore((s) => s.tonnage);
  const chassisType = useProtoMechStore((s) => s.chassisType);
  const pointSize = useProtoMechStore((s) => s.pointSize);
  const engineRating = useProtoMechStore((s) => s.engineRating);
  const armorType = useProtoMechStore((s) => s.armorType);
  const hasMainGun = useProtoMechStore((s) => s.hasMainGun);
  const year = useProtoMechStore((s) => s.year);
  const walkMP = useProtoMechStore((s) => s.walkMP);
  const flankMP = useProtoMechStore((s) => s.flankMP);
  const jumpMP = useProtoMechStore((s) => s.jumpMP);
  const equipment = useProtoMechStore((s) => s.equipment);
  const armorByLocation = useProtoMechStore((s) => s.armorByLocation);
  const structureByLocation = useProtoMechStore((s) => s.structureByLocation);
  const unitType = useProtoMechStore((s) => s.unitType);
  const techBase = useProtoMechStore((s) => s.techBase);
  const mulId = useProtoMechStore((s) => s.mulId);
  const chassisName = useProtoMechStore((s) => s.chassis);

  const totalArmor = useMemo(
    () => sumByLocation(armorByLocation),
    [armorByLocation],
  );

  const guidance = useMemo(
    () =>
      getProtoMechBuildGuidance({
        tonnage,
        chassisType,
        hasMainGun,
        armorByLocation,
        structureByLocation,
        armorType,
        equipment,
        walkMP,
        jumpMP,
        engineRating,
        year,
      }),
    [
      tonnage,
      chassisType,
      hasMainGun,
      armorByLocation,
      structureByLocation,
      armorType,
      equipment,
      walkMP,
      jumpMP,
      engineRating,
      year,
    ],
  );
  const checks = (
    <FamilyBuildStatus
      familyLabel="ProtoMech"
      unitName={chassisName}
      issues={guidance}
      onNavigate={onNavigate}
      compact={compact}
    />
  );

  // Live single-unit construction mass from the established ProtoMech weight owner.
  const weightBreakdown = useMemo(
    () =>
      computeProtoWeightBreakdown({
        weightPerUnit: tonnage,
        engineRating,
        armorType,
        hasMainGun,
        armorByLocation,
        equipment,
        metadata: { year },
      }),
    [
      tonnage,
      engineRating,
      armorType,
      hasMainGun,
      armorByLocation,
      equipment,
      year,
    ],
  );

  const completeMass =
    weightBreakdown.total !== null &&
    Number.isFinite(weightBreakdown.total) &&
    weightBreakdown.missingEquipment.length === 0
      ? weightBreakdown.total
      : null;

  const protoWeightContext = { unitType: unitType ?? UnitType.PROTOMECH };

  const weightAssessment =
    completeMass !== null
      ? assessUnitWeight(completeMass, tonnage, protoWeightContext)
      : null;
  const massKnown =
    weightAssessment !== null &&
    Number.isFinite(weightAssessment.remaining) &&
    Number.isFinite(weightAssessment.allocated) &&
    Number.isFinite(weightAssessment.design);

  const minimumAssessment =
    !massKnown &&
    weightBreakdown.minimum !== undefined &&
    Number.isFinite(weightBreakdown.minimum)
      ? assessUnitWeight(weightBreakdown.minimum, tonnage, protoWeightContext)
      : null;
  const minimumOverweight =
    minimumAssessment !== null && minimumAssessment.overweight;

  const unavailableReasons = [
    ...new Set(
      weightBreakdown.missingEquipment.filter((item) => item.length > 0),
    ),
  ];
  const unavailableReasonText =
    unavailableReasons.length > 0
      ? unavailableReasons.join('; ')
      : 'unresolved ProtoMech mass';

  const weightStatus: StatusLevel = massKnown
    ? weightAssessment.overweight
      ? 'error'
      : weightAssessment.remaining === 0
        ? 'success'
        : 'normal'
    : minimumOverweight
      ? 'error'
      : 'warning';

  const weightValue = massKnown
    ? formatKilograms(weightAssessment.remaining)
    : 'Unavailable';
  const weightSubValue = massKnown
    ? weightAssessment.overweight
      ? `${formatKilograms(weightAssessment.allocated)} used (Overweight)`
      : `${formatKilograms(weightAssessment.allocated)} used`
    : minimumOverweight && minimumAssessment !== null
      ? `>= ${formatKilograms(minimumAssessment.allocated)} used (Overweight)`
      : 'Unresolved mass';
  const weightTitle =
    massKnown && completeMass !== null
      ? `${formatKilograms(weightAssessment.allocated)} of ${formatKilograms(weightAssessment.design)} (single ProtoMech)`
      : `Construction weight unavailable: ${unavailableReasonText}`;
  const compactWeightText = massKnown
    ? weightAssessment.overweight
      ? `${formatKilograms(weightAssessment.remaining)} over`
      : `${formatKilograms(weightAssessment.remaining)} free`
    : minimumOverweight
      ? 'Overweight (mass unavailable)'
      : 'Mass unavailable';
  const compactWeightClass =
    weightStatus === 'error'
      ? 'text-red-400'
      : weightStatus === 'warning'
        ? 'text-warning'
        : 'text-text-theme-secondary';

  // Synthesise just enough of the `IProtoMechUnit` shape for the BV owner.
  const bvUnit = useMemo(
    () =>
      ({
        id: mulId,
        unitType,
        techBase,
        tonnage,
        chassisType,
        walkMP,
        runMP: flankMP,
        jumpMP,
        armorByLocation,
        structureByLocation,
        equipment,
      }) as never as IProtoMechUnit,
    [
      mulId,
      unitType,
      techBase,
      tonnage,
      chassisType,
      walkMP,
      flankMP,
      jumpMP,
      armorByLocation,
      structureByLocation,
      equipment,
    ],
  );

  const breakdown = useMemo(
    () => calculateProtoMechBV(bvUnit, { gunnery, piloting }),
    [bvUnit, gunnery, piloting],
  );

  const validPointCount = resolvePointCount(pointSize);
  const pointBV = useMemo(
    () =>
      validPointCount === null
        ? null
        : calculateProtoPointBV(
            Array.from({ length: validPointCount }, () => bvUnit),
            { gunnery, piloting },
          ),
    [validPointCount, bvUnit, gunnery, piloting],
  );

  const pointBvValue = pointBV !== null ? pointBV : 'Unavailable';
  const pointBvSubValue =
    validPointCount !== null
      ? `${validPointCount}-proto point`
      : 'Point count unavailable';
  const pointBvStatus: StatusLevel =
    validPointCount !== null ? 'normal' : 'warning';
  const pointBvTitle =
    validPointCount !== null
      ? `${validPointCount} × ${breakdown.final} single-unit BV`
      : 'Point count is missing or invalid (expected 1–5); no Point BV fabricated';

  if (compact) {
    return (
      <UnitStatusBar compact className={className}>
        <span className="text-text-theme-primary font-medium">
          {formatTons(tonnage)} {chassisLabel(chassisType, tonnage)}
        </span>
        <span className={compactWeightClass} title={weightTitle}>
          {compactWeightText}
        </span>
        <span className="text-text-theme-secondary">
          {walkMP}/{flankMP}
          {jumpMP > 0 ? `/${jumpMP}J` : ''}
        </span>
        <span className="text-text-theme-secondary">{totalArmor} armor</span>
        <span className="text-text-theme-primary font-semibold">
          BV {breakdown.final}
          <span
            className={`ml-1 font-normal ${
              pointBV !== null ? 'text-text-theme-secondary' : 'text-warning'
            }`}
            title={pointBvTitle}
          >
            {pointBV !== null && validPointCount !== null
              ? `(${validPointCount}-proto pt ${pointBV})`
              : '(pt unavailable)'}
          </span>
        </span>
        {checks}
      </UnitStatusBar>
    );
  }

  return (
    <UnitStatusBar className={className} testId="proto-status-bar">
      <StatusItem
        label="Tonnage"
        value={formatTons(tonnage)}
        subValue={chassisLabel(chassisType, tonnage)}
      />

      <StatusItem
        label="Weight Free"
        value={weightValue}
        subValue={weightSubValue}
        status={weightStatus}
        title={weightTitle}
      />

      <StatusItem
        label="Movement"
        value={`${walkMP}/${flankMP}${jumpMP > 0 ? `/${jumpMP}J` : ''}`}
        subValue="Walk/Flank/Jump"
      />

      <StatusItem
        label="Armor"
        value={totalArmor}
        subValue="points allocated"
      />

      <StatusItem
        label="Structure"
        value={sumByLocation(structureByLocation)}
        subValue="points"
      />

      <StatusItem
        label="BV"
        value={breakdown.final}
        subValue={`def ${Math.round(breakdown.defensiveBV)} / off ${Math.round(breakdown.offensiveBV)}`}
        status="success"
      />

      <StatusItem
        label="Point BV"
        value={pointBvValue}
        subValue={pointBvSubValue}
        status={pointBvStatus}
        title={pointBvTitle}
      />

      {checks}
    </UnitStatusBar>
  );
}

export default ProtoMechStatusBar;
