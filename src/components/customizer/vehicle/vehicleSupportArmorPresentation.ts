/**
 * Pure presentation and input-parsing helpers for ground vehicle & Support
 * Vehicle armor controls (`VehicleArmorTab.tsx`).
 *
 * Delegates every BAR rating, material resolution, per-point weight, small
 * support kilogram threshold, and mass formatting rule to its existing single
 * owner — zero duplicated tables or formulas.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `SupportTank.java:67-76`, `SupportVTOL.java:64-73` (`setBARRating` updates protection only)
 *   - `BLKFile.java:484-532,921,1061` (uniform BAR material 43..51 independent of `<barrating>`)
 *   - `TestSupportVehicle.java:585-639` (`maxArmorFactor`, `armorWeightPerPoint`)
 *   - `EntityWeightClass.java:76,80-99,277-318` & `RoundWeight.java:51-52,84-88` (Small SV `< 5 t` kg standard)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `SVArmorTab.java:132-151,172-179,229-236` (`armorTypeChanged`, `armorBARRatingChanged`, `armorFactorChanged`)
 *   - `MVFArmorView.java:232-286` (patchwork disables uniform budget; Small SV `< 5 t` factor/kg)
 *   - `ArmorAllocationView.java:243-294` (`kg/Point` for Small SV, unavailable budget handling)
 *   - `UnitUtil.java:844-851` (`getMaximumArmorTonnage`)
 */

import {
  ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';
import {
  isSupportBarRating,
  resolveBarMaterialRating,
} from '@/types/construction/SupportArmorCodes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TECH_RATING_VALUES } from '@/types/validation/TechRating';
import {
  getSupportVehicleBarArmorWeight,
  getSupportVehicleBarRatings,
  resolveSupportVehicleArmorTechRating,
} from '@/utils/construction/vehicle/armor';
import {
  formatSupportBarArmorLabel,
  type getVehicleArmorEditorFigures,
} from '@/utils/construction/vehicle/editorArmor';
import { getSupportNonBarArmorWeightPerPoint } from '@/utils/construction/vehicle/supportArmorBudget';
import {
  formatNativeUnitMass,
  usesSmallSupportKilogramReadout,
} from '@/utils/physical/unitMassFormatting';
import { isValidWeight } from '@/utils/physical/weightUtils';

import type { SelectOption } from '../tabs/SelectOptions';

import { ARMOR_TYPE_OPTIONS } from './VehicleArmorTab.constants';

export type VehicleArmorEditorFigures = ReturnType<
  typeof getVehicleArmorEditorFigures
>;

export interface VehicleArmorTabStateInput {
  readonly unitType: UnitType;
  readonly tonnage: number;
  readonly armorType: ArmorTypeEnum;
  readonly usesBarArmor?: boolean;
  readonly barRating: number | null;
  readonly barMaterialRating?: number;
  readonly armorTechRating?: number;
  readonly armorTonnage: number;
}

export interface VehicleArmorTabViewModel {
  readonly isSupport: boolean;
  readonly isSmallSupport: boolean;
  readonly isUniformBar: boolean;
  readonly hasListedArmorOption: boolean;
  readonly barLabel: string;
  readonly barMaterialSelectValue: string;
  readonly barMaterialOptions: readonly SelectOption<string>[];
  readonly barRatingSelectValue: string;
  readonly barRatingOptions: readonly SelectOption<string>[];
  readonly identityNote?: string;
  readonly hasMaxArmor: boolean;
  readonly hasPoints: boolean;
  readonly kgPerPoint?: number;
  readonly massLabel: 'Armor Mass (kg)' | 'Armor Tonnage';
  readonly maxMassDisplay: string;
  readonly inputStep: number;
  readonly inputMax: number | undefined;
  readonly canEditTonnage: boolean;
  readonly canMaximize: boolean;
  readonly canAutoAllocate: boolean;
  readonly unavailableReason?: string;
}

const TECH_RATING_LABELS_BY_VALUE: ReadonlyMap<number, string> = new Map(
  Object.entries(TECH_RATING_VALUES).map(([label, value]) => [value, label]),
);

const SUPPORT_BAR_RATING_OPTIONS: readonly SelectOption<string>[] =
  getSupportVehicleBarRatings().map((rating) => ({
    value: String(rating),
    label: `BAR ${rating}`,
  }));

function buildBarMaterialControl(
  isPatchwork: boolean,
  isUniformBar: boolean,
  resolvedMaterialBar: number | undefined,
  barMaterialRating: number | undefined,
): Pick<
  VehicleArmorTabViewModel,
  'barMaterialSelectValue' | 'barMaterialOptions'
> {
  if (isUniformBar && resolvedMaterialBar !== undefined) {
    return {
      barMaterialSelectValue: String(resolvedMaterialBar),
      barMaterialOptions: SUPPORT_BAR_RATING_OPTIONS,
    };
  }
  const placeholderLabel = isUniformBar
    ? barMaterialRating !== undefined
      ? `Invalid (${barMaterialRating})`
      : 'Unspecified'
    : isPatchwork
      ? 'None (Patchwork)'
      : barMaterialRating !== undefined
        ? `Contradictory (${barMaterialRating})`
        : 'None (non-BAR)';
  return {
    barMaterialSelectValue: '',
    barMaterialOptions: [
      { value: '', label: placeholderLabel },
      ...SUPPORT_BAR_RATING_OPTIONS,
    ],
  };
}

function buildBarRatingControl(
  barRating: number | null,
): Pick<VehicleArmorTabViewModel, 'barRatingSelectValue' | 'barRatingOptions'> {
  const baseOptions: readonly SelectOption<string>[] = [
    { value: '', label: 'Unspecified' },
    ...SUPPORT_BAR_RATING_OPTIONS,
  ];
  if (barRating === null) {
    return { barRatingSelectValue: '', barRatingOptions: baseOptions };
  }
  if (isSupportBarRating(barRating)) {
    return {
      barRatingSelectValue: String(barRating),
      barRatingOptions: baseOptions,
    };
  }
  return {
    barRatingSelectValue: String(barRating),
    barRatingOptions: [
      { value: String(barRating), label: `Invalid (${barRating})` },
      ...baseOptions,
    ],
  };
}

/** Why the explicit BAR material rating cannot be used, if it cannot. */
function barMaterialError(
  state: VehicleArmorTabStateInput,
  isUniformBar: boolean,
  resolvedMaterialBar: number | undefined,
): string | undefined {
  if (state.barMaterialRating === undefined) return undefined;
  if (!isUniformBar) {
    return `Contradictory BAR material rating (${state.barMaterialRating}) on non-BAR ${state.armorType} armor.`;
  }
  return resolvedMaterialBar === undefined
    ? `Invalid BAR material rating (${state.barMaterialRating}); valid range is 2-10.`
    : undefined;
}

function buildSupportIdentityNote(
  state: VehicleArmorTabStateInput,
  isPatchwork: boolean,
  isUniformBar: boolean,
  barLabel: string,
  resolvedMaterialBar: number | undefined,
): string | undefined {
  if (isPatchwork) {
    return 'Patchwork armor configures armor types per location.';
  }
  const materialError = barMaterialError(
    state,
    isUniformBar,
    resolvedMaterialBar,
  );
  if (materialError !== undefined || !isUniformBar) {
    return materialError;
  }
  if (
    resolvedMaterialBar !== undefined &&
    state.barRating !== null &&
    state.barRating !== resolvedMaterialBar
  ) {
    return `Installed armor material: ${barLabel}.`;
  }
  if (resolvedMaterialBar !== undefined && state.barRating === null) {
    return `Installed armor material: BAR ${resolvedMaterialBar} (protection rating unspecified).`;
  }
  return undefined;
}

function resolveSupportWeightPerPointTons(
  state: VehicleArmorTabStateInput,
  isUniformBar: boolean,
  resolvedMaterialBar: number | undefined,
): { readonly perPointTons: number } | { readonly unavailableReason: string } {
  const materialError = barMaterialError(
    state,
    isUniformBar,
    resolvedMaterialBar,
  );
  if (materialError !== undefined) {
    return { unavailableReason: materialError };
  }
  if (isUniformBar) {
    if (resolvedMaterialBar === undefined) {
      return {
        unavailableReason:
          'Select a BAR material rating (2-10) to compute armor budget.',
      };
    }
    const effectiveTechRating = resolveSupportVehicleArmorTechRating(
      state.armorTechRating,
    );
    const perPointTons = getSupportVehicleBarArmorWeight(
      1,
      resolvedMaterialBar,
      effectiveTechRating,
      true,
    );
    if (!Number.isFinite(perPointTons) || perPointTons < 0.001) {
      const techLabel = TECH_RATING_LABELS_BY_VALUE.get(effectiveTechRating);
      return {
        unavailableReason: techLabel
          ? `BAR ${resolvedMaterialBar} armor is not available at Armor Tech Rating ${techLabel}.`
          : `Invalid armor tech rating (${String(state.armorTechRating)}).`,
      };
    }
    return { perPointTons };
  }

  const pointsPerTon = getArmorDefinition(state.armorType)?.pointsPerTon;
  const perPointTons =
    pointsPerTon !== undefined
      ? getSupportNonBarArmorWeightPerPoint(pointsPerTon)
      : undefined;
  return perPointTons !== undefined
    ? { perPointTons }
    : {
        unavailableReason: `Armor budget is unavailable for ${state.armorType}.`,
      };
}

/** Parse `BAR Material` `<select>` value into `2..10`, or `null` on placeholder/invalid. */
export function parseBarMaterialSelection(rawValue: string): number | null {
  if (rawValue === '') return null;
  const rating = Number(rawValue);
  return isSupportBarRating(rating) ? rating : null;
}

/** Parse `BAR Protection Rating` `<select>` value into clear, valid `2..10`, or ignore. */
export function parseBarProtectionSelection(
  rawValue: string,
):
  | { readonly kind: 'clear' }
  | { readonly kind: 'rating'; readonly rating: number }
  | { readonly kind: 'ignore' } {
  if (rawValue === '') return { kind: 'clear' };
  const rating = Number(rawValue);
  return isSupportBarRating(rating)
    ? { kind: 'rating', rating }
    : { kind: 'ignore' };
}

/** Build the complete presentation view model for `VehicleArmorTab`. */
export function buildVehicleArmorTabViewModel(
  state: VehicleArmorTabStateInput,
  figures: VehicleArmorEditorFigures,
): VehicleArmorTabViewModel {
  const isSupport = state.unitType === UnitType.SUPPORT_VEHICLE;
  const isPatchwork = state.armorType === ArmorTypeEnum.PATCHWORK;
  const isUniformBar = isSupport && state.usesBarArmor === true && !isPatchwork;
  const hasListedArmorOption = ARMOR_TYPE_OPTIONS.some(
    (option) => option.value === state.armorType,
  );
  const isSmallSupport = usesSmallSupportKilogramReadout({
    tonnage: state.tonnage,
    unitType: state.unitType,
  });
  const resolvedMaterialBar = isUniformBar
    ? resolveBarMaterialRating({
        barMaterialRating: state.barMaterialRating,
        barRating: state.barRating,
      })
    : undefined;
  const barLabel = formatSupportBarArmorLabel({
    barMaterialRating: state.barMaterialRating,
    barRating: state.barRating,
  });

  const hasValidTonnage = Number.isFinite(state.tonnage) && state.tonnage > 0;
  const hasMaxArmor =
    hasValidTonnage &&
    Number.isFinite(figures.maxTotalArmor) &&
    figures.maxTotalArmor >= 0;
  const massLabel: 'Armor Mass (kg)' | 'Armor Tonnage' = isSmallSupport
    ? 'Armor Mass (kg)'
    : 'Armor Tonnage';

  const base = {
    isSupport,
    isSmallSupport,
    isUniformBar,
    hasListedArmorOption,
    barLabel,
    ...buildBarMaterialControl(
      isPatchwork,
      isUniformBar,
      resolvedMaterialBar,
      state.barMaterialRating,
    ),
    ...buildBarRatingControl(state.barRating),
    identityNote: isSupport
      ? buildSupportIdentityNote(
          state,
          isPatchwork,
          isUniformBar,
          barLabel,
          resolvedMaterialBar,
        )
      : undefined,
    hasMaxArmor,
    massLabel,
  };

  const unavailable = (
    unavailableReason: string,
  ): VehicleArmorTabViewModel => ({
    ...base,
    hasPoints: false,
    kgPerPoint: undefined,
    maxMassDisplay: '—',
    inputStep: isSmallSupport ? 1 : 0.5,
    inputMax: undefined,
    canEditTonnage: false,
    canMaximize: false,
    canAutoAllocate: false,
    unavailableReason,
  });

  if (!hasValidTonnage) {
    return unavailable(
      'Vehicle tonnage must be a positive finite number to compute armor budget.',
    );
  }
  if (isPatchwork) {
    return unavailable(
      'Patchwork armor is configured per location; uniform armor budget is unavailable.',
    );
  }

  let kgPerPoint: number | undefined;
  if (isSupport) {
    const density = resolveSupportWeightPerPointTons(
      state,
      isUniformBar,
      resolvedMaterialBar,
    );
    if ('unavailableReason' in density) {
      return unavailable(density.unavailableReason);
    }
    kgPerPoint = Math.round(density.perPointTons * 1000);
  }

  const hasMaxTonnage = isValidWeight(figures.maxUsefulTonnage);
  const hasValidArmorTonnage = isValidWeight(state.armorTonnage);
  const hasPoints =
    hasValidArmorTonnage && Number.isFinite(figures.availablePoints);
  const canEditTonnage = hasMaxTonnage;

  return {
    ...base,
    hasPoints,
    kgPerPoint,
    maxMassDisplay: hasMaxTonnage
      ? formatNativeUnitMass(figures.maxUsefulTonnage, {
          kilogramStandard: isSmallSupport,
        })
      : '—',
    inputStep: isSmallSupport
      ? kgPerPoint !== undefined && kgPerPoint > 0
        ? kgPerPoint
        : 1
      : 0.5,
    inputMax: hasMaxTonnage
      ? isSmallSupport
        ? Math.round(figures.maxUsefulTonnage * 1000)
        : figures.maxUsefulTonnage
      : undefined,
    canEditTonnage,
    canMaximize: canEditTonnage && hasMaxArmor && figures.maxTotalArmor > 0,
    canAutoAllocate: hasPoints && figures.availablePoints > 0,
    unavailableReason: !hasValidArmorTonnage
      ? 'Armor mass must be a non-negative finite number.'
      : !hasMaxTonnage
        ? 'Armor budget is unavailable for the current armor configuration.'
        : undefined,
  };
}
