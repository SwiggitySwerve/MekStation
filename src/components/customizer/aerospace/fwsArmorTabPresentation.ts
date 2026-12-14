/**
 * Pure presentation helpers for Fixed-Wing Support (FWS) armor controls.
 *
 * Delegates all support-armor identities, BAR labels, tech ratings, and
 * small-support kilogram formatting to their existing single owners, and
 * consumes precomputed figures from `@/utils/construction/aerospace/fwsEditorArmor`.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestSupportVehicle.java:556-575,585-639` (legal support armors, max factor, per-point weight)
 *   - `BLKFile.java:484-532` (separate BAR material vs protection rating, patchwork)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `MVFArmorView.java:166-177,232-286` (`cbSVTechRating` uniform BAR only, patchwork, Small SV)
 *   - `ArmorAllocationView.java:243-294` (max, raw/bought, available, wasted, unallocated, `kg/Point` vs `Points/Ton`)
 */

import type { FwsArmorEditorFigures } from '@/utils/construction/aerospace/fwsEditorArmor';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  isSupportBarRating,
  resolveBarMaterialRating,
} from '@/types/construction/SupportArmorCodes';
import { TECH_RATING_VALUES } from '@/types/validation/TechRating';
import { isFwsStateUsingBarArmor } from '@/utils/construction/aerospace/fwsArmorIdentity';
import { getSupportVehicleBarRatings } from '@/utils/construction/vehicle/armor';
import { formatSupportBarArmorLabel } from '@/utils/construction/vehicle/editorArmor';

import type { SelectOption } from '../tabs/SelectOptions';

import {
  formatNativeUnitMass,
  usesSmallSupportKilogramReadout,
} from '../shared/unitMassFormatting';

export type { FwsArmorEditorFigures };

export interface FwsArmorPresentationState {
  readonly tonnage: number;
  readonly armorType: ArmorTypeEnum;
  readonly usesBarArmor?: boolean;
  readonly barRating?: number;
  readonly barMaterialRating?: number;
  readonly armorTechRating?: number;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
}

export const FWS_BAR_CURRENT_VALUE = '__FWS_BAR_CURRENT__';
export const FWS_BAR_OPTION_PREFIX = 'BAR:';

export const FWS_TECH_RATING_OPTIONS: readonly SelectOption<number>[] =
  Object.entries(TECH_RATING_VALUES).map(([label, value]) => ({
    label,
    value,
  }));

export const FWS_NON_BAR_ARMOR_OPTIONS: readonly SelectOption<string>[] = [
  { value: ArmorTypeEnum.STANDARD, label: 'Standard' },
  { value: ArmorTypeEnum.REACTIVE, label: 'Reactive' },
  { value: ArmorTypeEnum.REFLECTIVE, label: 'Reflective' },
  { value: ArmorTypeEnum.STEALTH, label: 'Stealth' },
  {
    value: ArmorTypeEnum.BALLISTIC_REINFORCED,
    label: 'Ballistic-Reinforced',
  },
];

export const FWS_BAR_ARMOR_OPTIONS: readonly SelectOption<string>[] =
  getSupportVehicleBarRatings().map((rating) => ({
    value: `${FWS_BAR_OPTION_PREFIX}${rating}`,
    label: `BAR ${rating}`,
  }));

function isFiniteNonNegative(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isPositiveFinite(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isFwsPatchworkState(state: {
  readonly armorType: ArmorTypeEnum;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
}): boolean {
  return (
    state.armorType === ArmorTypeEnum.PATCHWORK ||
    state.armorTypeByArc !== undefined
  );
}

export interface FwsArmorIdentitySummary {
  readonly isPatchwork: boolean;
  readonly isBarArmor: boolean;
  readonly barLabel: string;
  readonly selectValue: string;
  readonly selectOptions: readonly SelectOption<string>[];
  readonly barNote?: string;
}

/** Resolve honest BAR, preserved uniform non-BAR, and patchwork display for FWS. */
export function getFwsArmorIdentitySummary(
  state: Pick<
    FwsArmorPresentationState,
    | 'armorType'
    | 'usesBarArmor'
    | 'barRating'
    | 'barMaterialRating'
    | 'armorTypeByArc'
  >,
): FwsArmorIdentitySummary {
  const isPatchwork = isFwsPatchworkState(state);
  const isBarArmor = !isPatchwork && isFwsStateUsingBarArmor(state);
  const barLabel = formatSupportBarArmorLabel({
    barMaterialRating: state.barMaterialRating,
    barRating: state.barRating,
  });
  const resolvedMaterialBar = resolveBarMaterialRating({
    barMaterialRating: state.barMaterialRating,
    barRating: state.barRating,
  });

  const baseOptions: SelectOption<string>[] = [
    ...FWS_BAR_ARMOR_OPTIONS,
    ...FWS_NON_BAR_ARMOR_OPTIONS,
  ];

  let selectValue: string;
  let selectOptions: readonly SelectOption<string>[] = baseOptions;
  let barNote: string | undefined;

  if (isPatchwork) {
    selectValue = ArmorTypeEnum.PATCHWORK;
    selectOptions = [
      { value: ArmorTypeEnum.PATCHWORK, label: 'Patchwork' },
      ...baseOptions,
    ];
    barNote = 'Patchwork armor configures armor types per arc.';
  } else if (isBarArmor) {
    const isSplitBar =
      resolvedMaterialBar !== undefined &&
      state.barRating !== undefined &&
      state.barRating !== resolvedMaterialBar;
    const isInvalidExplicitMaterial =
      state.barMaterialRating !== undefined &&
      resolvedMaterialBar === undefined;

    if (resolvedMaterialBar === undefined || isSplitBar) {
      selectValue = FWS_BAR_CURRENT_VALUE;
      selectOptions = [
        { value: FWS_BAR_CURRENT_VALUE, label: barLabel },
        ...baseOptions,
      ];
    } else {
      selectValue = `${FWS_BAR_OPTION_PREFIX}${resolvedMaterialBar}`;
    }

    if (isInvalidExplicitMaterial) {
      barNote = `Invalid BAR material rating (${state.barMaterialRating}); valid range is 2-10.`;
    } else if (isSplitBar) {
      barNote = `Installed armor material: ${barLabel}.`;
    } else if (
      state.barMaterialRating !== undefined &&
      state.barRating === undefined
    ) {
      barNote = `Installed armor material: ${barLabel} (protection BAR unknown).`;
    }
  } else {
    selectValue = state.armorType;
    const isListed = FWS_NON_BAR_ARMOR_OPTIONS.some(
      (option) => option.value === state.armorType,
    );
    if (!isListed) {
      selectOptions = [
        { value: state.armorType, label: state.armorType },
        ...baseOptions,
      ];
    }
    if (state.barMaterialRating !== undefined) {
      barNote = `Contradictory BAR material rating (${state.barMaterialRating}) on non-BAR ${state.armorType} armor.`;
    } else {
      barNote = `Protection rating for ${state.armorType} armor (non-BAR).`;
    }
  }

  return {
    isPatchwork,
    isBarArmor,
    barLabel,
    selectValue,
    selectOptions,
    barNote,
  };
}

export type ParsedFwsArmorTypeSelection =
  | { readonly kind: 'preserve' }
  | { readonly kind: 'bar'; readonly rating: number }
  | { readonly kind: 'uniform'; readonly armorType: ArmorTypeEnum };

export function parseFwsArmorTypeSelection(
  rawValue: string,
): ParsedFwsArmorTypeSelection {
  if (
    rawValue === FWS_BAR_CURRENT_VALUE ||
    rawValue === ArmorTypeEnum.PATCHWORK
  ) {
    return { kind: 'preserve' };
  }
  if (rawValue.startsWith(FWS_BAR_OPTION_PREFIX)) {
    const rating = Number(rawValue.slice(FWS_BAR_OPTION_PREFIX.length));
    if (isSupportBarRating(rating)) {
      return { kind: 'bar', rating };
    }
    return { kind: 'preserve' };
  }
  return { kind: 'uniform', armorType: rawValue as ArmorTypeEnum };
}

export function getPreservedNumberOptions(
  baseOptions: readonly SelectOption<number>[],
  currentValue: number | undefined,
): readonly SelectOption<number>[] {
  if (
    currentValue === undefined ||
    baseOptions.some((option) => option.value === currentValue)
  ) {
    return baseOptions;
  }
  return [
    { value: currentValue, label: `Invalid (${currentValue})` },
    ...baseOptions,
  ];
}

export function formatFwsPointsPerTon(kgPerPoint: number | undefined): string {
  if (!isPositiveFinite(kgPerPoint)) return '—';
  const ppt = 1000 / kgPerPoint;
  if (!Number.isFinite(ppt)) return '—';
  return Number.isInteger(ppt) ? String(ppt) : ppt.toFixed(2);
}

export function formatFwsKgPerPoint(kgPerPoint: number | undefined): string {
  if (!isPositiveFinite(kgPerPoint)) return '—';
  return Number.isInteger(kgPerPoint)
    ? String(kgPerPoint)
    : kgPerPoint.toFixed(1);
}

export interface FwsArmorTabViewModel {
  readonly identity: FwsArmorIdentitySummary;
  readonly isSmallFws: boolean;
  readonly hasMaxPoints: boolean;
  readonly hasRawPoints: boolean;
  readonly hasAvailablePoints: boolean;
  readonly hasMaxTonnage: boolean;
  readonly hasInstalledTonnage: boolean;
  readonly maximumPoints: number | undefined;
  readonly rawPoints: number | undefined;
  readonly availablePoints: number | undefined;
  readonly unallocatedPoints: number;
  readonly wastedPoints: number;
  readonly overLimitPoints: number;
  readonly canEditTonnage: boolean;
  readonly canMaximize: boolean;
  readonly canAutoAllocate: boolean;
  readonly canEditArmorTechRating: boolean;
  readonly massLabel: 'Armor Mass (kg)' | 'Armor Tonnage';
  readonly maxMassDisplay: string;
  readonly installedMassLabel: 'Installed Mass:' | 'Installed Tonnage:';
  readonly installedMassDisplay: string;
  readonly rateLabel: 'kg/Point:' | 'Points/Ton:';
  readonly rateDisplay: string;
  readonly inputStep: number;
  readonly inputMax: number | undefined;
  readonly unavailableReason: string | undefined;
  readonly armorTechRatingOptions: readonly SelectOption<number>[];
}

export function buildFwsArmorTabViewModel(
  state: FwsArmorPresentationState,
  figures: FwsArmorEditorFigures,
  allocatedPoints: number,
): FwsArmorTabViewModel {
  const identity = getFwsArmorIdentitySummary(state);
  const isSmallFws = usesSmallSupportKilogramReadout({
    tonnage: state.tonnage,
    isFixedWingSupport: true,
  });

  const hasMaxPoints = isFiniteNonNegative(figures.maximumPoints);
  const hasRawPoints = isFiniteNonNegative(figures.rawPoints);
  const hasAvailablePoints = isFiniteNonNegative(figures.availablePoints);
  const hasMaxTonnage = isFiniteNonNegative(figures.maximumTonnage);
  const hasKgPerPoint = isPositiveFinite(figures.kgPerPoint);
  const hasInstalledTonnage = isFiniteNonNegative(figures.installedTonnage);

  const maximumPoints = hasMaxPoints ? figures.maximumPoints : undefined;
  const rawPoints = hasRawPoints ? figures.rawPoints : undefined;
  const availablePoints = hasAvailablePoints
    ? figures.availablePoints
    : undefined;

  const unallocatedPoints =
    availablePoints !== undefined
      ? availablePoints - allocatedPoints
      : Number.NaN;
  const wastedPoints =
    rawPoints !== undefined && availablePoints !== undefined
      ? Math.max(0, rawPoints - availablePoints)
      : 0;
  const overLimitPoints =
    maximumPoints !== undefined
      ? Math.max(0, allocatedPoints - maximumPoints)
      : 0;

  const canEditTonnage = !identity.isPatchwork && hasMaxTonnage;
  const canMaximize =
    canEditTonnage && maximumPoints !== undefined && maximumPoints > 0;
  const canAutoAllocate =
    !identity.isPatchwork &&
    availablePoints !== undefined &&
    availablePoints > 0;
  const canEditArmorTechRating = !identity.isPatchwork && identity.isBarArmor;

  const maxMassDisplay =
    canEditTonnage && figures.maximumTonnage !== undefined
      ? formatNativeUnitMass(figures.maximumTonnage, {
          kilogramStandard: isSmallFws,
        })
      : '—';

  const installedMassDisplay =
    hasInstalledTonnage && figures.installedTonnage !== undefined
      ? formatNativeUnitMass(figures.installedTonnage, {
          kilogramStandard: isSmallFws,
        })
      : '—';

  const inputMax =
    canEditTonnage && figures.maximumTonnage !== undefined
      ? isSmallFws
        ? Math.round(figures.maximumTonnage * 1000)
        : figures.maximumTonnage
      : undefined;

  const unavailableReason =
    figures.reason ??
    (identity.isPatchwork
      ? 'Patchwork armor is configured per arc; uniform armor budget is unavailable.'
      : !hasAvailablePoints || !hasMaxTonnage
        ? 'Armor budget is unavailable for the current support armor configuration.'
        : undefined);

  return {
    identity,
    isSmallFws,
    hasMaxPoints,
    hasRawPoints,
    hasAvailablePoints,
    hasMaxTonnage,
    hasInstalledTonnage,
    maximumPoints,
    rawPoints,
    availablePoints,
    unallocatedPoints,
    wastedPoints,
    overLimitPoints,
    canEditTonnage,
    canMaximize,
    canAutoAllocate,
    canEditArmorTechRating,
    massLabel: isSmallFws ? 'Armor Mass (kg)' : 'Armor Tonnage',
    maxMassDisplay,
    installedMassLabel: isSmallFws ? 'Installed Mass:' : 'Installed Tonnage:',
    installedMassDisplay,
    rateLabel: isSmallFws ? 'kg/Point:' : 'Points/Ton:',
    rateDisplay: isSmallFws
      ? formatFwsKgPerPoint(figures.kgPerPoint)
      : formatFwsPointsPerTon(figures.kgPerPoint),
    inputStep: isSmallFws
      ? hasKgPerPoint && figures.kgPerPoint !== undefined
        ? figures.kgPerPoint
        : 1
      : 0.5,
    inputMax,
    unavailableReason,
    armorTechRatingOptions: getPreservedNumberOptions(
      FWS_TECH_RATING_OPTIONS,
      state.armorTechRating,
    ),
  };
}
