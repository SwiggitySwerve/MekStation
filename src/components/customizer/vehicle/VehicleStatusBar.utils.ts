import { formatTons } from '@/utils/formatting';
import { atTonnageBoundary, tonnageDifference } from '@/utils/physical/tonnage';
import { isValidWeight } from '@/utils/physical/weightUtils';
import { type assessUnitWeight } from '@/utils/validation/unitWeight';

import { formatKilograms } from '../shared/unitMassFormatting';
import { EQUIPMENT_DATA_UNAVAILABLE_TEXT } from '../shared/unitStatStatus';
import { type StatusLevel } from '../tabs/StatusItem';
/** Compatibility facade; construction owns vehicle weight composition. */
export { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';
export type {
  EquipmentResolver,
  VehicleWeightState,
  VehicleWeightBreakdown,
} from '@/utils/construction/vehicle/weightComposition';

/** Numeric formatting preserves unavailable mass instead of displaying zero. */
export function formatVehicleWeight(
  weight: number | null,
  isLoading = false,
  isUnavailable = false,
  kilogramStandard = false,
): string {
  const unavailableText = isUnavailable
    ? EQUIPMENT_DATA_UNAVAILABLE_TEXT
    : isLoading
      ? 'Loading'
      : 'Unknown';
  if (weight === null || !Number.isFinite(weight)) return unavailableText;
  const formatted = kilogramStandard
    ? formatKilograms(weight)
    : formatTons(weight);
  return formatted === '—' ? unavailableText : formatted;
}

/**
 * Local 0.01 t boundary (user precision rule via `assessUnitWeight`).
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`TestEntity.java:147-150,1083`,
 * `UnitVerifierOptions.xml:135-137`): tanks and support vehicles allow 0 t overweight.
 */
export function getVehicleWeightStatus(
  assessment: ReturnType<typeof assessUnitWeight> | null,
): StatusLevel {
  if (assessment === null || !Number.isFinite(assessment.remaining)) {
    return 'warning';
  }
  if (assessment.overweight) return 'error';
  if (assessment.remaining < 0) return 'warning';
  if (assessment.remaining === 0) return 'success';
  return 'normal';
}

export function formatWeightFreePercent(
  remaining: number | null,
  tonnage: number,
): string | undefined {
  if (
    remaining === null ||
    !Number.isFinite(remaining) ||
    !Number.isFinite(tonnage) ||
    tonnage <= 0
  ) {
    return undefined;
  }
  const percent = Math.round((remaining / tonnage) * 100);
  return `${percent === 0 ? 0 : percent}%`;
}

export interface VehicleWeightHintOptions {
  readonly kilogramStandard?: boolean;
  readonly isLoading?: boolean;
  readonly isUnavailable?: boolean;
  readonly unavailableReason?: string;
}

/**
 * Hover mass details for `VehicleStatusBar`.
 * Keeps the local assessment authoritative while showing a supplemental
 * `MegaMek verifier` mass only for supported `TestTank` vehicles/VTOLs when it
 * differs from the local allocated value.
 */
export function formatVehicleWeightHint(
  assessment: ReturnType<typeof assessUnitWeight> | null,
  verifierRounded: number | null,
  options: VehicleWeightHintOptions = {},
): string {
  const {
    kilogramStandard = false,
    isLoading = false,
    isUnavailable = false,
    unavailableReason,
  } = options;
  const massKnown =
    assessment !== null &&
    Number.isFinite(assessment.allocated) &&
    Number.isFinite(assessment.design) &&
    Number.isFinite(assessment.remaining);
  if (!massKnown) {
    if (isUnavailable) {
      return unavailableReason ?? 'Equipment data unavailable';
    }
    return isLoading ? 'Loading equipment mass' : 'Mass unavailable';
  }
  const formatBalance = (tons: number) =>
    kilogramStandard ? formatKilograms(tons) : formatTons(tons);
  const base = `${formatBalance(assessment.allocated)} of ${formatBalance(assessment.design)} used`;
  if (
    kilogramStandard ||
    verifierRounded === null ||
    !isValidWeight(verifierRounded)
  ) {
    return base;
  }
  const delta = tonnageDifference(verifierRounded, assessment.allocated);
  if (!Number.isFinite(delta) || delta === 0) {
    return base;
  }
  const verifierText = formatTons(verifierRounded);
  if (verifierText === '—') {
    return base;
  }
  const verifierOverweight =
    !assessment.overweight &&
    Number.isFinite(assessment.limit) &&
    verifierRounded > assessment.limit &&
    !atTonnageBoundary(verifierRounded, assessment.limit);
  return `${base}; MegaMek verifier: ${verifierText}${verifierOverweight ? ' (overweight)' : ''}`;
}
