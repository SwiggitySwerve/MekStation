/**
 * Pure state-transition helpers for uniform support armor editing (ground
 * Support Vehicles and Fixed-Wing Support aircraft), composing the existing
 * `SupportArmorCodes` owners without duplicating BAR rating or material rules.
 *
 * Pinned upstream authority:
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `SupportTank.java:67-76`, `SupportVTOL.java:64-73`, `FixedWingSupport.java:84-93`
 *     (`setBARRating` updates protection only, never `armorType`)
 *   - `BLKFile.java:484-532,921,1061` (uniform BAR material 43..51 is separate from `<barrating>`)
 *   - `TestSupportVehicle.java:630-639` (weight per point reads installed material, not protection)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `SVArmorTab.java:132-151` (uniform material selection assigns `armor.getBAR()`; Patchwork does not)
 *   - `SVArmorTab.java:172-179` (`armorBARRatingChanged` calls only `setBARRating`)
 */
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  distinctBarMaterial,
  isSupportBarRating,
  resolveBarMaterialRating,
} from '@/types/construction/SupportArmorCodes';

export interface SupportProtectionEditState<
  TBar extends number | null | undefined,
> {
  readonly isSupport: boolean;
  readonly armorType: ArmorTypeEnum;
  /** Whether the unit currently installs uniform BAR armor (caller's BAR-mode owner). */
  readonly usesBarArmor: boolean;
  readonly barRating: TBar;
  readonly barMaterialRating?: number;
  /** True when per-location patchwork armor data is installed (e.g. aerospace `armorTypeByArc !== undefined`). */
  readonly hasPatchworkDetails?: boolean;
}

export interface SupportProtectionEditPatch<
  TBar extends number | null | undefined,
> {
  readonly barRating: TBar;
  readonly barMaterialRating?: number;
}

export interface SupportBarMaterialEditState {
  readonly isSupport: boolean;
  readonly armorType: ArmorTypeEnum;
  /** Whether the unit currently installs uniform BAR armor (caller's BAR-mode owner). */
  readonly usesBarArmor: boolean;
  readonly barRating: number | null | undefined;
  readonly barMaterialRating?: number;
  /** True when per-location patchwork armor data is installed (e.g. aerospace `armorTypeByArc !== undefined`). */
  readonly hasPatchworkDetails?: boolean;
}

export interface SupportBarMaterialEditPatch {
  readonly armorType?: ArmorTypeEnum.STANDARD;
  readonly usesBarArmor?: true;
  readonly barMaterialRating: number | undefined;
}

export interface SupportArmorTypeEditState<
  TBar extends number | null | undefined,
> {
  readonly isSupport: boolean;
  readonly armorType: ArmorTypeEnum;
  /** Raw stored `usesBarArmor` flag so legacy `undefined` on support units still transitions cleanly to `false`. */
  readonly usesBarArmor?: boolean;
  readonly barRating: TBar;
  readonly barMaterialRating?: number;
  /** True when extra armor metadata must be cleared (e.g. aerospace `armorTypeByArc` or `smallCraftArmorType`). */
  readonly hasExtraArmorMetadata?: boolean;
}

export interface SupportArmorTypeEditPatch {
  readonly armorType: ArmorTypeEnum;
  readonly usesBarArmor?: false;
  readonly barMaterialRating?: undefined;
  readonly barRating?: number;
}

/**
 * Edit only the support protection rating (`barRating`).
 *
 * On uniform BAR armor, preserves the implicit installed BAR material in
 * `barMaterialRating` whenever protection diverges from (or clears) the
 * installed material, and normalizes `barMaterialRating` back to `undefined`
 * via `distinctBarMaterial` when protection matches the installed material.
 * Never fabricates `barMaterialRating` on non-BAR or Patchwork armor, never
 * erases a malformed explicit `barMaterialRating`, and returns `null` (no-op)
 * for non-support units, invalid ratings, or unchanged values.
 */
export function editSupportProtectionRating<
  TBar extends number | null | undefined,
>(
  state: SupportProtectionEditState<TBar>,
  nextBarRating: TBar,
): SupportProtectionEditPatch<TBar> | null {
  if (!state.isSupport) return null;
  if (
    nextBarRating !== null &&
    nextBarRating !== undefined &&
    !isSupportBarRating(nextBarRating)
  ) {
    return null;
  }
  if (Object.is(nextBarRating, state.barRating)) return null;

  const isUniformBar =
    state.usesBarArmor &&
    state.armorType !== ArmorTypeEnum.PATCHWORK &&
    !state.hasPatchworkDetails;
  if (!isUniformBar) {
    return { barRating: nextBarRating };
  }

  // Never erase an explicit malformed material rating and let protection silently replace it.
  if (
    state.barMaterialRating !== undefined &&
    !isSupportBarRating(state.barMaterialRating)
  ) {
    return { barRating: nextBarRating };
  }

  const installedMaterial = resolveBarMaterialRating(state);
  if (installedMaterial === undefined) {
    return { barRating: nextBarRating };
  }

  const { barMaterialRating } = distinctBarMaterial(
    installedMaterial,
    nextBarRating,
  );
  return {
    barRating: nextBarRating,
    barMaterialRating,
  };
}

/**
 * Author or select a uniform BAR material (`barMaterialRating` 2..10), or clear
 * an explicit `barMaterialRating` override (`undefined`).
 *
 * Selecting a valid BAR rating enters uniform BAR mode (`armorType: STANDARD`,
 * `usesBarArmor: true`) while leaving protection `barRating` untouched and
 * storing `barMaterialRating` via `distinctBarMaterial`. Returns `null` (no-op)
 * for non-support units, invalid ratings, or when the effective uniform BAR
 * material is already installed with no patchwork details to clear.
 */
export function editSupportBarMaterialRating(
  state: SupportBarMaterialEditState,
  nextBarMaterialRating: number | undefined,
): SupportBarMaterialEditPatch | null {
  if (!state.isSupport) return null;

  if (nextBarMaterialRating === undefined) {
    if (state.barMaterialRating === undefined) return null;
    return { barMaterialRating: undefined };
  }

  if (!isSupportBarRating(nextBarMaterialRating)) return null;

  const isCurrentlyUniformBar =
    state.usesBarArmor &&
    state.armorType === ArmorTypeEnum.STANDARD &&
    !state.hasPatchworkDetails;
  const currentMaterial = isCurrentlyUniformBar
    ? resolveBarMaterialRating(state)
    : undefined;
  if (isCurrentlyUniformBar && currentMaterial === nextBarMaterialRating) {
    return null;
  }

  const { barMaterialRating } = distinctBarMaterial(
    nextBarMaterialRating,
    state.barRating,
  );
  return {
    armorType: ArmorTypeEnum.STANDARD,
    usesBarArmor: true,
    barMaterialRating,
  };
}

/**
 * Select a non-BAR or Patchwork `ArmorTypeEnum`.
 *
 * On support units, clears uniform BAR material (`usesBarArmor: false`,
 * `barMaterialRating: undefined`) and assigns the selected material's own
 * default BAR rating for uniform non-BAR armors (`SVArmorTab.java:132-140`),
 * while leaving `barRating` untouched when switching to `PATCHWORK`
 * (`SVArmorTab.java:133`). Returns `null` (no-op) when nothing would change.
 */
export function editSupportArmorType<TBar extends number | null | undefined>(
  state: SupportArmorTypeEditState<TBar>,
  nextArmorType: ArmorTypeEnum,
  getDefaultBarRating: (armorType: ArmorTypeEnum) => number,
): SupportArmorTypeEditPatch | null {
  if (!state.isSupport) {
    const clearBarFlag = state.usesBarArmor === true;
    const clearBarMaterial = state.barMaterialRating !== undefined;
    if (
      state.armorType === nextArmorType &&
      !clearBarFlag &&
      !clearBarMaterial &&
      !state.hasExtraArmorMetadata
    ) {
      return null;
    }
    return {
      armorType: nextArmorType,
      ...(clearBarFlag ? { usesBarArmor: false as const } : {}),
      ...(clearBarMaterial ? { barMaterialRating: undefined } : {}),
    };
  }

  if (nextArmorType === ArmorTypeEnum.PATCHWORK) {
    if (
      state.armorType === ArmorTypeEnum.PATCHWORK &&
      state.usesBarArmor === false &&
      state.barMaterialRating === undefined &&
      !state.hasExtraArmorMetadata
    ) {
      return null;
    }
    return {
      armorType: ArmorTypeEnum.PATCHWORK,
      usesBarArmor: false,
      barMaterialRating: undefined,
    };
  }

  const nextBarRating = getDefaultBarRating(nextArmorType);
  if (
    state.armorType === nextArmorType &&
    state.usesBarArmor === false &&
    state.barMaterialRating === undefined &&
    state.barRating === nextBarRating &&
    !state.hasExtraArmorMetadata
  ) {
    return null;
  }
  return {
    armorType: nextArmorType,
    usesBarArmor: false,
    barMaterialRating: undefined,
    barRating: nextBarRating,
  };
}
