/**
 * Single-owner FixedWingSupport armor material identity helpers shared across
 * BLK import, live editor mass projection, definition mapping, and BLK export.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:484-532` (`loadSVArmor`)
 * - `FixedWingSupport.java:65-114` (`hasBARArmor` checks installed material)
 * - `ArmorType.java:61,70-102,301-335,545-785,920-1166`
 * - `TechConstants.java:58-59` (`T_IS_TW_NON_BOX = 1`, `T_CLAN_TW = 2`)
 */

import { encodeBlkArmorType } from '@/services/conversion/BlkArmorCodes';
import {
  readSupportArmorTechLevel,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { sidedArmorTechBase } from '@/services/units/unitLoaderService/componentMappers';
import {
  ArmorTypeEnum,
  getJavaArmorTechProgression,
  JAVA_PATCHWORK_ARMOR_CODE,
} from '@/types/construction/ArmorType';
import {
  barArmorTypeCode,
  barRatingFromArmorCode,
  distinctBarMaterial,
  usesFixedWingBarArmor,
  isSupportBarRating,
  resolveBarMaterialRating,
} from '@/types/construction/SupportArmorCodes';
import { TechBase } from '@/types/enums/TechBase';
import { standardArmorTechLevel } from '@/types/formats/ArmorTechSide';
import { resolveVehicleClanArmor } from '@/utils/construction/vehicle/armor';

export interface FwsArmorStateFacts {
  readonly armorType: ArmorTypeEnum;
  readonly usesBarArmor?: boolean;
  readonly barRating?: number;
  readonly barMaterialRating?: number;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
}

export interface FwsNonBarArmorSpec {
  readonly code: number;
  readonly techLevel?: number;
}

/**
 * Single-owner diagnostic for unsupported FixedWingSupport patchwork armor.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:484-499` (`loadSVArmor` starts at `i = 1`, skipping `Nose`
 *   index `0`, iterates unarmored `Wings`/`Body` indices `4..5`, parses string
 *   `<loc>_armor_tech` via `getDataAsInt`, and overwrites every location's
 *   `armorTechLevel` with `sv.isClan()`)
 * - `BLKFile.java:926-936,948-956` vs `BLKFixedWingSupportFile.java:63-66,126-129`
 *   (`encode` writes `[Nose, LW, RW, Aft]` while reload reads `[Nose, RW, LW, Aft]`)
 * - `FixedWingSupport.java:61-71`, `Entity.java:4600-4602` (`firstArmorIndex() == 0`)
 */
export const FWS_PATCHWORK_UNSUPPORTED_REASON =
  'Patchwork armor is unsupported for FixedWingSupport: pinned MegaMek BLK load/save cannot preserve Nose armor, per-location tech side, or wing arc order.';

const FWS_PATCHWORK_LOCATION_TAG_PATTERN =
  /^.+_(?:armor_type|barrating|armor_tech|armor_tech_level|armor_tech_rating)$/i;

/**
 * True when a FixedWingSupport BLK `rawTags` map carries any per-location
 * patchwork armor tag (`<Location>_armor_type`, `<Location>_barrating`,
 * `<Location>_armor_tech*`). Top-level tags (`armor_type`, `barrating`,
 * `armor_tech*`) have no `<Location>_` prefix and return `false`.
 */
export function hasFwsBlkPatchworkTags(
  rawTags?: Readonly<Record<string, string | readonly string[] | undefined>>,
): boolean {
  if (!rawTags) return false;
  return Object.entries(rawTags).some(
    ([key, value]) =>
      value !== undefined && FWS_PATCHWORK_LOCATION_TAG_PATTERN.test(key),
  );
}

/**
 * Single-owner predicate for FixedWingSupport BLK patchwork armor:
 * top-level `armor_type === 7` (`T_ARMOR_PATCHWORK`) or any per-location
 * patchwork tag in `rawTags`.
 */
export function isFwsBlkPatchwork(input: {
  readonly rawTags?: Readonly<
    Record<string, string | readonly string[] | undefined>
  >;
  readonly armorType?: number;
}): boolean {
  const armorField = readBlkInteger(
    input.rawTags as
      | Readonly<Record<string, string | readonly string[]>>
      | undefined,
    'armor_type',
    input.armorType,
  );
  return (
    armorField.value === JAVA_PATCHWORK_ARMOR_CODE ||
    input.armorType === JAVA_PATCHWORK_ARMOR_CODE ||
    hasFwsBlkPatchworkTags(input.rawTags)
  );
}

/**
 * Single-owner predicate for FixedWingSupport editor or parsed-unit patchwork
 * armor state (`ArmorTypeEnum.PATCHWORK`, numeric code `7`, any `armorTypeByArc`
 * map, or unedited `sourceOnly.armorTypeCode === 7`).
 */
export function isFwsArmorStatePatchwork(
  state: {
    readonly armorType?: ArmorTypeEnum | number;
    readonly armorTypeByArc?: Readonly<Record<string, number>>;
  },
  sourceOnly?: {
    readonly armorTypeCode?: number;
    readonly baselineArmorType?: ArmorTypeEnum;
  },
): boolean {
  if (typeof state.armorType === 'number') {
    if (state.armorType === JAVA_PATCHWORK_ARMOR_CODE) return true;
  } else if (state.armorType === ArmorTypeEnum.PATCHWORK) {
    return true;
  }
  if (state.armorTypeByArc !== undefined) return true;
  return (
    sourceOnly?.armorTypeCode === JAVA_PATCHWORK_ARMOR_CODE &&
    (sourceOnly.baselineArmorType === undefined ||
      state.armorType === sourceOnly.baselineArmorType)
  );
}

/**
 * Determine whether a FixedWingSupport editor state carries installed BAR
 * armor material versus uniform non-BAR armor.
 *
 * Preserves legacy states (where `usesBarArmor` is omitted and BAR was encoded
 * as `ArmorTypeEnum.STANDARD` + `barRating`) while honoring explicit
 * `usesBarArmor` and explicit `barMaterialRating`.
 */
export function isFwsStateUsingBarArmor(state: FwsArmorStateFacts): boolean {
  if (isFwsArmorStatePatchwork(state)) return false;
  return usesFixedWingBarArmor(
    state,
    state.armorType === ArmorTypeEnum.STANDARD,
  );
}

/**
 * Resolve uniform non-BAR FixedWingSupport armor to its support-vehicle BLK
 * `armor_type` code (`encodeBlkArmorType`) and explicit `armor_tech_level` when
 * the enum encodes an IS/Clan side.
 */
export function resolveFwsNonBarArmor(
  armorType: ArmorTypeEnum,
): FwsNonBarArmorSpec {
  const code = encodeBlkArmorType(armorType);
  const pairSide = sidedArmorTechBase(armorType);
  if (pairSide !== undefined)
    return { code, techLevel: standardArmorTechLevel(pairSide) };
  // A single registered variant wins even on the opposite chassis
  // (ArmorType.java:70-82). A shared material has no separate side.
  const side = getJavaArmorTechProgression(code, false)?.techBase;
  if (side === undefined || side === 'ALL') return { code };
  return {
    code,
    techLevel: standardArmorTechLevel(
      side === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE,
    ),
  };
}

export type FwsBlkImportArmorResult =
  | {
      readonly ok: true;
      readonly armorCode: number;
      readonly barRating?: number;
      readonly barMaterialRating?: number;
      readonly armorComponentTechBase?: 'CLAN' | 'INNER_SPHERE';
    }
  | { readonly ok: false; readonly error: string };

/**
 * Resolve FixedWingSupport BLK armor material, protection rating, distinct BAR
 * material rating, and opposite armor tech side (`BLKFile.java:484-532`).
 */
export function resolveFwsBlkImportArmor(input: {
  readonly rawTags: Readonly<Record<string, string | readonly string[]>>;
  readonly armorType?: number;
  readonly barRating?: number;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
  readonly unitIsClan: boolean;
}): FwsBlkImportArmorResult {
  const armorField = readBlkInteger(
    input.rawTags,
    'armor_type',
    input.armorType,
  );
  if (armorField.present && armorField.value === undefined) {
    return {
      ok: false,
      error: `Invalid BLK armor_type: ${JSON.stringify(
        input.rawTags.armor_type ?? input.armorType,
      )}`,
    };
  }
  if (
    isFwsBlkPatchwork({
      rawTags: input.rawTags,
      armorType: input.armorType,
    }) ||
    input.armorTypeByArc !== undefined
  ) {
    return { ok: false, error: FWS_PATCHWORK_UNSUPPORTED_REASON };
  }
  const barField = readBlkInteger(input.rawTags, 'barrating', input.barRating);
  let barRating: number | undefined;
  if (barField.present) {
    if (barField.value === undefined || !isSupportBarRating(barField.value)) {
      return {
        ok: false,
        error: `Invalid BLK barrating: ${JSON.stringify(
          input.rawTags.barrating ?? input.barRating,
        )}`,
      };
    }
    barRating = barField.value;
  }
  const armorCode = armorField.present
    ? armorField.value
    : barRating !== undefined
      ? barArmorTypeCode(barRating)
      : undefined;
  if (armorCode === undefined) {
    return {
      ok: false,
      error: 'Missing FixedWingSupport armor_type and barrating tags',
    };
  }

  const materialBar = barRatingFromArmorCode(armorCode);

  const armorTechField = readSupportArmorTechLevel(input.rawTags);
  if (armorTechField.present && armorTechField.value === undefined) {
    return {
      ok: false,
      error: `Invalid BLK armor_tech_level: ${JSON.stringify(
        input.rawTags.armor_tech_level,
      )}`,
    };
  }
  let armorComponentTechBase: 'CLAN' | 'INNER_SPHERE' | undefined;
  if (
    materialBar === undefined &&
    armorTechField.present &&
    armorTechField.value !== undefined
  ) {
    const armorIsClan = resolveVehicleClanArmor(
      armorTechField.value,
      input.unitIsClan,
    );
    if (armorIsClan !== input.unitIsClan) {
      armorComponentTechBase = armorIsClan ? 'CLAN' : 'INNER_SPHERE';
    }
  }
  return {
    ok: true,
    armorCode,
    ...(barRating !== undefined ? { barRating } : {}),
    ...distinctBarMaterial(materialBar, barRating),
    ...(armorComponentTechBase !== undefined ? { armorComponentTechBase } : {}),
  };
}

export interface FwsEditorArmorProjectionResult {
  readonly usesBarArmor: boolean;
  readonly armorType?: number;
  readonly barRating?: number;
  readonly armorTechLevel?: number;
  readonly gaps: readonly {
    readonly code: 'missing-fws-bar-rating';
    readonly field: string;
    readonly message: string;
  }[];
}

/**
 * Project live FixedWingSupport editor armor state into BLK `armor_type`,
 * optional `barrating`, optional `armor_tech_level`, and any explicit BAR gaps.
 */
export function resolveFwsEditorArmorProjection(
  state: FwsArmorStateFacts,
  sourceOnly?: {
    readonly armorTypeCode?: number;
    readonly armorTechLevel?: number;
    readonly baselineArmorType?: ArmorTypeEnum;
  },
): FwsEditorArmorProjectionResult {
  if (isFwsArmorStatePatchwork(state, sourceOnly)) {
    return {
      usesBarArmor: false,
      armorType: JAVA_PATCHWORK_ARMOR_CODE,
      gaps: [],
    };
  }
  const usesBarArmor = isFwsStateUsingBarArmor(state);
  const gaps: {
    readonly code: 'missing-fws-bar-rating';
    readonly field: string;
    readonly message: string;
  }[] = [];
  let armorType: number | undefined;
  let barRating: number | undefined;
  let armorTechLevel: number | undefined;

  if (usesBarArmor) {
    let pushedBarGap = false;
    if (state.barRating !== undefined) {
      if (!isSupportBarRating(state.barRating)) {
        gaps.push({
          code: 'missing-fws-bar-rating',
          field: 'barRating',
          message: 'Fixed-Wing Support requires BAR rating (2-10)',
        });
        pushedBarGap = true;
      } else {
        barRating = state.barRating;
      }
    }
    const materialBar = resolveBarMaterialRating({
      barMaterialRating: state.barMaterialRating,
      barRating: state.barRating,
    });
    if (materialBar === undefined) {
      if (!pushedBarGap) {
        gaps.push({
          code: 'missing-fws-bar-rating',
          field:
            state.barMaterialRating !== undefined
              ? 'barMaterialRating'
              : 'barRating',
          message: 'Fixed-Wing Support requires BAR rating (2-10)',
        });
      }
    } else {
      armorType = barArmorTypeCode(materialBar);
    }
    return { usesBarArmor, armorType, barRating, gaps };
  }

  if (state.barMaterialRating !== undefined) {
    gaps.push({
      code: 'missing-fws-bar-rating',
      field: 'barMaterialRating',
      message:
        'Fixed-Wing Support non-BAR armor cannot carry barMaterialRating',
    });
  }
  if (state.barRating !== undefined) {
    if (!isSupportBarRating(state.barRating)) {
      gaps.push({
        code: 'missing-fws-bar-rating',
        field: 'barRating',
        message: 'Fixed-Wing Support requires BAR rating (2-10)',
      });
    } else {
      barRating = state.barRating;
    }
  }
  if (
    sourceOnly?.armorTypeCode !== undefined &&
    (sourceOnly.baselineArmorType === undefined ||
      state.armorType === sourceOnly.baselineArmorType)
  ) {
    armorType = sourceOnly.armorTypeCode;
    armorTechLevel = sourceOnly.armorTechLevel;
  } else {
    const armorSpec = resolveFwsNonBarArmor(state.armorType);
    armorType = armorSpec.code;
    armorTechLevel = armorSpec.techLevel;
  }
  return { usesBarArmor, armorType, barRating, armorTechLevel, gaps };
}
