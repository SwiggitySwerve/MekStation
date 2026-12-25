/**
 * Pure projection from live `AerospaceState` (plus optional unedited source-only
 * facts) into an `IBlkDocument` consumed by `computeAerospaceConstructionMass`.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `BLKAeroSpaceFighterFile.java:133-189`, `BLKConvFighterFile.java:106-166`
 * - `BLKSmallCraftFile.java:140-203`, `BLKFixedWingSupportFile.java:90-175`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { encodeBlkEngine } from '@/services/conversion/blkEngineIdentity';
import {
  ArmorTypeEnum,
  JAVA_PATCHWORK_ARMOR_CODE,
} from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type {
  AerospaceEditorMassGap,
  AerospaceEditorMassState,
  AerospaceEditorSourceOnlyFacts,
  ProjectedAerospaceEditorDocument,
} from './editorMassTypes';

import {
  resolveFighterArmor,
  resolveSmallCraftArmor,
} from './aerospaceArmorIdentity';
import {
  COCKPIT_CODE_BY_TYPE,
  PATCHWORK_TAG_BY_ARC,
  buildEquipmentByLocation,
  getAerospaceEditorVerifier,
  isValidTechRating,
  resolveActiveEngineType,
  resolveEditorTransporters,
} from './editorMassMappings';
import { isClanAerospaceChassis } from './engineRating';
import { resolveFwsEditorEngineCode } from './fixedWingSupportFuel';
import { resolveFwsEditorArmorProjection } from './fwsArmorIdentity';

type AerospaceEditorDocumentInput = AerospaceEditorMassState &
  Partial<
    Pick<AerospaceState, 'usesBarArmor' | 'barMaterialRating' | 'armorTonnage'>
  >;

interface SharedProjectionContext {
  readonly typeHeader: string;
  readonly isClanChassis: boolean;
  readonly armorArray: readonly number[];
  readonly totalArmorPoints: number;
  readonly transporters: readonly string[];
  readonly rawTags: Record<string, string | string[]>;
  readonly gaps: AerospaceEditorMassGap[];
}

function projectFwsDocument(
  state: AerospaceEditorDocumentInput,
  ctx: SharedProjectionContext,
  sourceOnly?: AerospaceEditorSourceOnlyFacts,
): IBlkDocument {
  const { rawTags, gaps } = ctx;
  const engineCode = resolveFwsEditorEngineCode(state);

  if (!isValidTechRating(state.structuralTechRating)) {
    gaps.push({
      code: 'missing-fws-structural-tech-rating',
      field: 'structuralTechRating',
      message: 'Fixed-Wing Support requires Structural Tech Rating (A-F)',
    });
  } else {
    rawTags.structural_tech_rating = String(state.structuralTechRating);
  }

  if (!isValidTechRating(state.engineTechRating)) {
    gaps.push({
      code: 'missing-fws-engine-tech-rating',
      field: 'engineTechRating',
      message: 'Fixed-Wing Support requires Engine Tech Rating (A-F)',
    });
  } else {
    rawTags.engine_tech_rating = String(state.engineTechRating);
  }

  const armorProj = resolveFwsEditorArmorProjection(state, sourceOnly);
  gaps.push(...armorProj.gaps);
  if (armorProj.armorType !== undefined) {
    rawTags.armor_type = String(armorProj.armorType);
  }
  if (armorProj.barRating !== undefined) {
    rawTags.barrating = String(armorProj.barRating);
  }
  if (armorProj.armorTechLevel !== undefined) {
    rawTags.armor_tech_level = String(armorProj.armorTechLevel);
  }
  const { armorType, usesBarArmor, barRating: validBarRating } = armorProj;

  if (armorType !== JAVA_PATCHWORK_ARMOR_CODE) {
    const resolvedArmorTechRating =
      state.armorTechRating !== undefined
        ? state.armorTechRating
        : sourceOnly?.armorTechRating;
    if (isValidTechRating(resolvedArmorTechRating)) {
      rawTags.armor_tech_rating = String(resolvedArmorTechRating);
    } else if (
      resolvedArmorTechRating !== undefined ||
      (usesBarArmor && ctx.totalArmorPoints > 0)
    ) {
      gaps.push({
        code: 'missing-fws-armor-tech-rating',
        field: 'armorTechRating',
        message:
          'Fixed-Wing Support with allocated armor requires Armor Tech Rating (A-F)',
      });
    }
  }

  if (state.isOmni) {
    const resolvedFireCon =
      state.baseChassisFireConWeight !== undefined
        ? state.baseChassisFireConWeight
        : sourceOnly?.baseChassisFireConWeight;
    if (
      resolvedFireCon === undefined ||
      !Number.isFinite(resolvedFireCon) ||
      resolvedFireCon < 0
    ) {
      gaps.push({
        code: 'missing-fws-omni-fire-control',
        field: 'baseChassisFireConWeight',
        message: 'Omni Fixed-Wing Support requires baseChassisFireConWeight',
      });
    } else {
      rawTags.baseChassisFireConWeight = String(resolvedFireCon);
    }
  }

  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'FixedWingSupport',
    mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
    name: state.chassis,
    model: state.model,
    year: state.year,
    type: ctx.typeHeader,
    motionType: 'Aerodyne',
    tonnage: state.tonnage,
    safeThrust: state.safeThrust,
    heatsinks: state.heatSinks,
    sinkType: state.doubleHeatSinks ? 1 : 0,
    fuel: state.fuelPoints,
    engineType: engineCode,
    armorType,
    ...(validBarRating !== undefined ? { barRating: validBarRating } : {}),
    armor: ctx.armorArray,
    equipmentByLocation: buildEquipmentByLocation(state.equipment, 'fws'),
    ...(ctx.transporters.length > 0 ? { transporters: ctx.transporters } : {}),
    ...(sourceOnly?.quirks?.length ? { quirks: [...sourceOnly.quirks] } : {}),
    rawTags,
  };
}

function projectSmallCraftDocument(
  state: AerospaceEditorDocumentInput,
  ctx: SharedProjectionContext,
  sourceOnly?: AerospaceEditorSourceOnlyFacts,
): IBlkDocument {
  const { rawTags } = ctx;
  const armorSpec = resolveSmallCraftArmor(
    state.armorType,
    state.smallCraftArmorType,
    state.smallCraftArmorTechBase,
  );
  if (armorSpec.techLevel !== undefined) {
    rawTags.armor_tech_level = String(armorSpec.techLevel);
  } else if (
    state.smallCraftArmorType !== undefined &&
    sourceOnly?.armorTechLevel !== undefined
  ) {
    rawTags.armor_tech_level = String(sourceOnly.armorTechLevel);
  }
  // TestSmallCraft.java:844 / TestEntity.java:584-586: charge paid labArmorTonnage
  // when live editor budget is supplied; omit when absent to preserve installed-source math.
  if (state.armorTonnage !== undefined) {
    rawTags.armorWeight = String(state.armorTonnage);
  }

  const rawOriginalBuildYear =
    state.originalBuildYear !== undefined
      ? state.originalBuildYear
      : sourceOnly?.originalBuildYear;
  const originalBuildYear =
    rawOriginalBuildYear !== undefined &&
    Number.isInteger(rawOriginalBuildYear) &&
    rawOriginalBuildYear > 0
      ? rawOriginalBuildYear
      : undefined;

  const rawDesignType =
    state.designType !== undefined ? state.designType : sourceOnly?.designType;
  const designType =
    rawDesignType === 0 || rawDesignType === 1 ? rawDesignType : undefined;

  const rawLifeBoat =
    state.lifeBoats !== undefined ? state.lifeBoats : sourceOnly?.lifeBoat;
  const lifeBoat =
    rawLifeBoat !== undefined &&
    Number.isInteger(rawLifeBoat) &&
    rawLifeBoat >= 0
      ? rawLifeBoat
      : undefined;

  const rawEscapePod =
    state.escapePods !== undefined ? state.escapePods : sourceOnly?.escapePod;
  const escapePod =
    rawEscapePod !== undefined &&
    Number.isInteger(rawEscapePod) &&
    rawEscapePod >= 0
      ? rawEscapePod
      : undefined;

  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'SmallCraft',
    mappedUnitType: UnitType.SMALL_CRAFT,
    name: state.chassis,
    model: state.model,
    year: state.year,
    ...(originalBuildYear !== undefined ? { originalBuildYear } : {}),
    type: ctx.typeHeader,
    motionType:
      state.motionType === AerospaceMotionType.SPHEROID
        ? 'Spheroid'
        : 'Aerodyne',
    tonnage: state.tonnage,
    safeThrust: state.safeThrust,
    heatsinks: state.heatSinks,
    sinkType: state.doubleHeatSinks ? 1 : 0,
    fuel: state.fuelPoints,
    structuralIntegrity: state.structuralIntegrity,
    armorType: armorSpec.code,
    armor: ctx.armorArray,
    ...(designType !== undefined ? { designType } : {}),
    ...(lifeBoat !== undefined ? { lifeBoat } : {}),
    ...(escapePod !== undefined ? { escapePod } : {}),
    equipmentByLocation: buildEquipmentByLocation(
      state.equipment,
      'smallCraft',
    ),
    ...(ctx.transporters.length > 0 ? { transporters: ctx.transporters } : {}),
    ...(sourceOnly?.quirks?.length ? { quirks: [...sourceOnly.quirks] } : {}),
    rawTags,
  };
}

function projectFighterDocument(
  state: AerospaceEditorDocumentInput,
  ctx: SharedProjectionContext,
  sourceOnly?: AerospaceEditorSourceOnlyFacts,
): IBlkDocument {
  const { rawTags } = ctx;
  const isConventional =
    state.aerospaceSubType === AerospaceSubType.CONVENTIONAL_FIGHTER;
  const activeEngine = resolveActiveEngineType(state, ctx.isClanChassis);
  const engineCode = Number(encodeBlkEngine(activeEngine));

  const engineMatchesBaseline =
    (sourceOnly?.baselineEngineType === undefined ||
      state.engineType === sourceOnly.baselineEngineType) &&
    (sourceOnly?.baselineAerospaceEngineType === undefined ||
      state.aerospaceEngineType === sourceOnly.baselineAerospaceEngineType);

  if (activeEngine === EngineType.XL_CLAN) {
    rawTags.clan_engine = 'true';
  } else if (activeEngine === EngineType.XL_IS) {
    rawTags.clan_engine = 'false';
  } else if (sourceOnly?.clanEngine !== undefined && engineMatchesBaseline) {
    rawTags.clan_engine = sourceOnly.clanEngine ? 'true' : 'false';
  }

  let armorType: number;
  if (state.armorTypeByArc !== undefined) {
    armorType = 7; // EquipmentType.T_ARMOR_PATCHWORK
    for (const [arcKey, label] of PATCHWORK_TAG_BY_ARC) {
      const code = state.armorTypeByArc[arcKey];
      if (code !== undefined) {
        rawTags[`${label}_armor_type`] = String(code);
      }
    }
  } else if (
    sourceOnly?.armorTypeCode !== undefined &&
    (sourceOnly.baselineArmorType === undefined ||
      state.armorType === sourceOnly.baselineArmorType)
  ) {
    armorType = sourceOnly.armorTypeCode;
    if (sourceOnly.armorTechLevel !== undefined) {
      rawTags.armor_tech_level = String(sourceOnly.armorTechLevel);
    }
  } else {
    const armorSpec = resolveFighterArmor(state.armorType);
    armorType = armorSpec.code;
    if (armorSpec.techLevel !== undefined) {
      rawTags.armor_tech_level = String(armorSpec.techLevel);
    }
  }

  if (
    armorType !== JAVA_PATCHWORK_ARMOR_CODE &&
    state.armorType !== ArmorTypeEnum.PATCHWORK &&
    state.armorTonnage !== undefined
  ) {
    // TestAero.java:1105-1109 / TestEntity.java:584-586: uniform fighters charge
    // paid labArmorTonnage when live editor budget is supplied; patchwork always
    // uses getWeightAllocatedArmor, and absent budget preserves installed-source math.
    rawTags.armorWeight = String(state.armorTonnage);
  }

  const resolvedVstol =
    state.vstol !== undefined ? state.vstol : sourceOnly?.vstol;
  if (isConventional && resolvedVstol === true) {
    rawTags.vstol = '1';
  }

  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: isConventional ? 'ConvFighter' : 'AeroSpaceFighter',
    mappedUnitType: isConventional
      ? UnitType.CONVENTIONAL_FIGHTER
      : UnitType.AEROSPACE,
    name: state.chassis,
    model: state.model,
    year: state.year,
    type: ctx.typeHeader,
    motionType: 'Aerodyne',
    tonnage: state.tonnage,
    safeThrust: state.safeThrust,
    heatsinks: state.heatSinks,
    sinkType: state.doubleHeatSinks ? 1 : 0,
    fuel: state.fuelPoints,
    engineType: engineCode,
    armorType,
    cockpitType: COCKPIT_CODE_BY_TYPE[state.cockpitType],
    armor: ctx.armorArray,
    equipmentByLocation: buildEquipmentByLocation(state.equipment, 'fighter'),
    ...(ctx.transporters.length > 0 ? { transporters: ctx.transporters } : {}),
    ...(sourceOnly?.quirks?.length ? { quirks: [...sourceOnly.quirks] } : {}),
    rawTags,
  };
}

/**
 * Project live `AerospaceState` (with optional unedited `sourceOnly` facts)
 * into a typed `IBlkDocument` and any explicit missing-input gaps.
 */
export function projectAerospaceEditorMassDocument(
  state: AerospaceEditorDocumentInput,
  sourceOnly?: AerospaceEditorSourceOnlyFacts,
): ProjectedAerospaceEditorDocument {
  const verifier = getAerospaceEditorVerifier(state);
  const gaps: AerospaceEditorMassGap[] = [];

  if (
    state.techBaseMode === TechBaseMode.MIXED &&
    state.chassisTechBase === undefined
  ) {
    gaps.push({
      code: 'unknown-mixed-chassis-tech-base',
      field: 'chassisTechBase',
      message:
        'Mixed-tech aerospace design is missing chassis tech base (Inner Sphere or Clan)',
    });
    return { verifier, gaps };
  }

  const isClanChassis = isClanAerospaceChassis(state);
  const typeHeader =
    state.techBaseMode === TechBaseMode.MIXED
      ? isClanChassis
        ? 'Mixed (Clan Chassis)'
        : 'Mixed (IS Chassis)'
      : isClanChassis
        ? 'Clan Level 2'
        : 'IS Level 2';

  // blk-aerospace-armor.json: [NOSE, RIGHT_WING, LEFT_WING, AFT]
  const armorArray: readonly number[] = [
    state.armorAllocation[AerospaceLocation.NOSE] ?? 0,
    state.armorAllocation[AerospaceLocation.RIGHT_WING] ?? 0,
    state.armorAllocation[AerospaceLocation.LEFT_WING] ?? 0,
    state.armorAllocation[AerospaceLocation.AFT] ?? 0,
  ];
  const totalArmorPoints = armorArray.reduce((sum, pts) => sum + pts, 0);

  const transporters = resolveEditorTransporters(
    state,
    verifier,
    sourceOnly,
    gaps,
  );

  const ctx: SharedProjectionContext = {
    typeHeader,
    isClanChassis,
    armorArray,
    totalArmorPoints,
    transporters,
    rawTags: {},
    gaps,
  };

  const document =
    verifier === 'TestSupportVehicle'
      ? projectFwsDocument(state, ctx, sourceOnly)
      : verifier === 'TestSmallCraft'
        ? projectSmallCraftDocument(state, ctx, sourceOnly)
        : projectFighterDocument(state, ctx, sourceOnly);

  return { verifier, document, gaps };
}
