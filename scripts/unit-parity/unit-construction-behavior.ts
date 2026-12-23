/**
 * Real production validator behavioral probes for `skip` and
 * `showUnderweightEntity` across all 11 `(family, verifierClass)` cells.
 *
 * Exercises actual production validators on self-contained, independently
 * mutated designs (BattleMech orchestrator + all 14 BLK handlers, including
 * BattleArmor, Infantry, and ProtoMek). Never infers from missing code, rigid
 * error strings, or committed test fixtures, and reports every refusal,
 * unexpected skip, fallback/unsupported path, and drift honestly.
 *
 * Pinned reference commits (`config/reference-policy/derivation.json` `goalPins`):
 * - megamek:    `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - megameklab: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 * - mm-data:    `50f7efef0c9f775b0258f8283525ed4f906e1985`
 * - mekhq:      `e7adc2c6f3b17ec8ad243d30843e22207fe935e4`
 */
import type {
  ISettingContext,
  LocalSetting,
} from './unit-construction-settings';

import { getEquipmentLookupService } from '../../packages/engine/src/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '../../packages/engine/src/services/equipment/EquipmentRegistry';
import { initializeUnitValidationRules } from '../../packages/engine/src/services/validation/initializeUnitValidation';
import { getUnitValidationRegistry } from '../../packages/engine/src/services/validation/UnitValidationRegistry';
import { UnitType } from '../../packages/engine/src/types/unit/BattleMechInterfaces';
import {
  aggregateCellObservations,
  checkCatalogForCell,
  checkOutcomesIntegrity,
  emptyCellResult,
  evaluateBlkDesign,
  probeCellsById,
  toBehaviorLocalSetting,
  type BehaviorProbeStatus,
  type CatalogCheckFn,
  type ICatalogCheckResult,
  type ICellProbeResult,
  type IEvaluationRequest,
  type IRulePin,
  type IValidationOutcome,
} from './unit-construction-behavior-core';
import { CELL_DESIGN_SPECS } from './unit-construction-behavior-designs';
import { captureMechValidity } from './unit-construction-validity';

export type {
  BehaviorProbeStatus,
  IEvaluationRequest,
  IRulePin,
  IValidationOutcome,
};

export const BEHAVIOR_GOAL_PINS = {
  megamek: '48fcb2f64a1b3f2d575707ce5653dad64927b587',
  megameklab: '62bf19360382049e2e6a1e8f24e859e27bdc5878',
  mmData: '50f7efef0c9f775b0258f8283525ed4f906e1985',
  mekhq: 'e7adc2c6f3b17ec8ad243d30843e22207fe935e4',
} as const;

export type BehaviorSettingKey = 'skip' | 'showUnderweightEntity';

export type BehaviorCellId = keyof typeof CELL_DESIGN_SPECS;

export const BEHAVIOR_CELL_IDS: readonly BehaviorCellId[] = Object.keys(
  CELL_DESIGN_SPECS,
).sort() as BehaviorCellId[];

const MM = BEHAVIOR_GOAL_PINS.megamek;

/**
 * Every rule `file:line` citation verified against local `goalPins.megamek`
 * (`48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 */
export const BEHAVIOR_RULE_PINS: {
  readonly skip: Readonly<Record<string, IRulePin>>;
  readonly showUnderweightEntity: Readonly<Record<string, IRulePin>>;
} = {
  skip: {
    TestMek: {
      megamekCommit: MM,
      site: 'TestMek.java:738 -> TestEntity.java:317-318',
      xmlSite:
        'TestXMLOption.java:70-71,178-180; UnitVerifierOptions.xml:46-48',
    },
    TestProtoMek: {
      megamekCommit: MM,
      site: 'TestProtoMek.java:249 -> TestEntity.java:317-318',
      xmlSite:
        'TestXMLOption.java:70-71,178-180; UnitVerifierOptions.xml:95-97',
    },
    TestTank: {
      megamekCommit: MM,
      site: 'TestTank.java:319 -> TestEntity.java:317-318',
      xmlSite:
        'TestXMLOption.java:70-71,178-180; UnitVerifierOptions.xml:146-148',
    },
    TestSupportVehicle: {
      megamekCommit: MM,
      site: 'TestSupportVehicle.java:1002 -> TestEntity.java:317-318',
      xmlSite:
        'TestXMLOption.java:70-71,178-180; UnitVerifierOptions.xml:146-148',
    },
    TestAero: {
      megamekCommit: MM,
      site: 'TestAero.java:790 -> TestEntity.java:317-318',
      xmlSite: 'TestXMLOption.java:70-71,178-180; EntityVerifier.java:88-89',
    },
    TestSmallCraft: {
      megamekCommit: MM,
      site: 'TestSmallCraft.java:557 -> TestEntity.java:317-318',
      xmlSite: 'TestXMLOption.java:70-71,178-180; EntityVerifier.java:88-89',
    },
    TestAdvancedAerospace: {
      megamekCommit: MM,
      site: 'TestAdvancedAerospace.java:658 -> TestEntity.java:317-318',
      xmlSite: 'TestXMLOption.java:70-71,178-180; EntityVerifier.java:88-89',
    },
    TestBattleArmor: {
      megamekCommit: MM,
      site: 'TestBattleArmor.java:1069 -> TestEntity.java:317-318',
      xmlSite: 'TestXMLOption.java:70-71,178-180; EntityVerifier.java:91-92',
    },
    TestInfantry: {
      megamekCommit: MM,
      site: 'TestInfantry.java:179 -> TestEntity.java:317-318',
      xmlSite: 'TestXMLOption.java:70-71,178-180; EntityVerifier.java:94-95',
    },
  },
  showUnderweightEntity: {
    TestMek: {
      megamekCommit: MM,
      site: 'TestMek.java:742 -> TestEntity.java:1063-1064,1088',
      xmlSite:
        'TestXMLOption.java:63-64,158-160; UnitVerifierOptions.xml:37-42',
    },
    TestProtoMek: {
      megamekCommit: MM,
      site: 'TestProtoMek.java:253 -> TestEntity.java:1063-1064,1088',
      xmlSite:
        'TestXMLOption.java:63-64,158-160; UnitVerifierOptions.xml:87-92',
    },
    TestTank: {
      megamekCommit: MM,
      site: 'TestTank.java:322 -> TestEntity.java:1063-1064,1088',
      xmlSite:
        'TestXMLOption.java:63-64,158-160; UnitVerifierOptions.xml:138-143',
    },
    TestSupportVehicle: {
      megamekCommit: MM,
      site: 'TestSupportVehicle.java:1006 -> TestEntity.java:1063-1064,1088',
      xmlSite:
        'TestXMLOption.java:63-64,158-160; UnitVerifierOptions.xml:138-143',
    },
    TestAero: {
      megamekCommit: MM,
      site: 'TestAero.java:793 -> TestEntity.java:1063-1064,1088',
      xmlSite: 'TestXMLOption.java:63-64,158-160; EntityVerifier.java:88-89',
    },
    TestSmallCraft: {
      megamekCommit: MM,
      site: 'TestSmallCraft.java:560 -> TestEntity.java:1063-1064,1088',
      xmlSite: 'TestXMLOption.java:63-64,158-160; EntityVerifier.java:88-89',
    },
    TestAdvancedAerospace: {
      megamekCommit: MM,
      site: 'TestAdvancedAerospace.java:661 -> TestEntity.java:1063-1064,1088',
      xmlSite: 'TestXMLOption.java:63-64,158-160; EntityVerifier.java:88-89',
    },
    TestBattleArmor: {
      megamekCommit: MM,
      site: 'TestBattleArmor.java:1072 -> TestBattleArmor.java:1033-1048',
      xmlSite: 'TestXMLOption.java:63-64,158-160; EntityVerifier.java:91-92',
    },
  },
};

const DEFAULT_MIN_UNDERWEIGHT: Readonly<Record<string, number>> = {
  TestMek: 1,
  TestProtoMek: 0,
  TestTank: 1,
  TestSupportVehicle: 1,
  TestAero: 1,
  TestSmallCraft: 1,
  TestAdvancedAerospace: 1,
  TestBattleArmor: 1,
};

const DEFAULT_MAX_OVERWEIGHT: Readonly<Record<string, number>> = {
  TestMek: 0,
  TestProtoMek: 0,
  TestTank: 0,
  TestSupportVehicle: 0,
  TestAero: 0.25,
  TestSmallCraft: 0.25,
  TestAdvancedAerospace: 0.25,
  TestBattleArmor: 0.25,
};

export interface ISubtypeSkipObservation {
  readonly subtype: string;
  readonly expectedHandler: string;
  readonly owner: string;
  readonly status: Exclude<BehaviorProbeStatus, 'inapplicable'>;
  readonly observed: boolean | null;
  readonly baseline: IValidationOutcome;
  readonly invalid: IValidationOutcome;
  readonly mutation: string;
  readonly reason: string | null;
}

export interface ISubtypeUnderweightObservation {
  readonly subtype: string;
  readonly expectedHandler: string;
  readonly owner: string;
  readonly status: Exclude<BehaviorProbeStatus, 'inapplicable'>;
  readonly observed: boolean | null;
  readonly baseline: IValidationOutcome;
  readonly underweight: IValidationOutcome;
  readonly overweight: IValidationOutcome;
  readonly designTons: number;
  readonly underweightDeltaTons: number;
  readonly overweightDeltaTons: number;
  readonly javaMinUnderweight: number;
  readonly javaMaxOverweight: number;
  readonly reason: string | null;
}

export type IBehaviorCellResult<
  TObs = ISubtypeSkipObservation | ISubtypeUnderweightObservation,
> = ICellProbeResult<BehaviorSettingKey, BehaviorProbeStatus, TObs>;

export interface IBehaviorProbeOptions {
  readonly javaOptions?: Record<string, unknown>;
  readonly checkCatalog?: CatalogCheckFn;
  readonly evaluate?: (req: IEvaluationRequest) => IValidationOutcome;
}

export function defaultCheckCatalog(): ICatalogCheckResult {
  const lookup = getEquipmentLookupService();
  const registry = getEquipmentRegistry();
  const load = lookup.getLoadResult();
  if (!registry.isReady()) {
    return {
      ok: false,
      reason:
        'equipment registry is not ready; refusing to run construction behavior probes against an uninitialized catalog',
    };
  }
  if (
    lookup.getDataSource() !== 'json' ||
    !load?.success ||
    load.itemsLoaded === 0
  ) {
    return {
      ok: false,
      reason: `equipment catalog dataSource is "${lookup.getDataSource()}" (itemsLoaded=${load?.itemsLoaded ?? 0}); refusing fallback catalog`,
    };
  }
  return { ok: true };
}

export function evaluateProductionDesign(
  req: IEvaluationRequest,
): IValidationOutcome {
  const { spec, variant } = req;
  if (spec.kind === 'mech') {
    try {
      initializeUnitValidationRules();
      const registered = getUnitValidationRegistry().getRulesForUnitType(
        UnitType.BATTLEMECH,
      );
      if (registered.length === 0) {
        return {
          stage: 'handler-unavailable',
          isValid: false,
          errors: [],
          warnings: [],
          handlerName: null,
          failure: 'UnitValidationRegistry has no BattleMech rules registered',
        };
      }
      const raw = spec[variant];
      const result = captureMechValidity(
        raw,
        `${spec.subtype}:${variant}`,
        req.validationYear,
      );
      return {
        stage: 'ok',
        isValid: result.isValid,
        errors: result.errors,
        warnings: result.warnings,
        handlerName: 'UnitValidationOrchestrator',
      };
    } catch (error) {
      return {
        stage: 'exception',
        isValid: false,
        errors: [],
        warnings: [],
        handlerName: 'UnitValidationOrchestrator',
        failure: String(error),
      };
    }
  }

  return evaluateBlkDesign(spec, variant, undefined, req.validationYear);
}

function resolveJavaNumericOption(
  javaOptions: Record<string, unknown> | undefined,
  key: string,
  fallback: number,
):
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly reason: string } {
  if (!javaOptions || !(key in javaOptions) || javaOptions[key] === undefined) {
    return { ok: true, value: fallback };
  }
  const raw = javaOptions[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    return {
      ok: false,
      reason: `javaOptions.${key} has invalid value ${JSON.stringify(raw)}`,
    };
  }
  return { ok: true, value: raw };
}

function isBehaviorCellId(id: string): id is BehaviorCellId {
  return Object.hasOwn(CELL_DESIGN_SPECS, id);
}

/**
 * Probe whether the production validator for `(family, verifierClass)` actually
 * executes validation (`skip = false`) on independently mutated designs across
 * every concrete handler subtype in the cell.
 */
export function probeCellSkip(
  family: string,
  verifierClass: string,
  options: IBehaviorProbeOptions = {},
): IBehaviorCellResult<ISubtypeSkipObservation> {
  const cellId = `${family}/${verifierClass}`;
  const javaPin = BEHAVIOR_RULE_PINS.skip[verifierClass] ?? null;
  if (!isBehaviorCellId(cellId) || !javaPin) {
    return emptyCellResult(
      'skip',
      family,
      verifierClass,
      'drift',
      javaPin,
      `unknown cell ${cellId} not in pinned behavior classification`,
    );
  }

  const catalogFailure = checkCatalogForCell(
    'skip',
    family,
    verifierClass,
    javaPin,
    options.checkCatalog ?? defaultCheckCatalog,
  );
  if (catalogFailure) return catalogFailure;

  const evaluate = options.evaluate ?? evaluateProductionDesign;
  const specs = CELL_DESIGN_SPECS[cellId];
  const observations: ISubtypeSkipObservation[] = specs.map((spec) => {
    const baseline = evaluate({
      family,
      verifierClass,
      subtype: spec.subtype,
      variant: 'baseline',
      spec,
    });
    const invalid = evaluate({
      family,
      verifierClass,
      subtype: spec.subtype,
      variant: 'invalid',
      spec,
    });

    const common = {
      subtype: spec.subtype,
      expectedHandler: spec.expectedHandler,
      owner: spec.owner,
      baseline,
      invalid,
      mutation: spec.invalidMutation,
    };

    const integrity = checkOutcomesIntegrity(spec.subtype, [
      ['baseline', baseline],
      ['invalid', invalid],
    ]);
    if (integrity) {
      return {
        ...common,
        status: integrity.status,
        observed: null,
        reason: integrity.reason,
      };
    }

    if (!baseline.isValid) {
      return {
        ...common,
        status: 'refusal',
        observed: null,
        reason: `valid baseline rejected (${baseline.errors.join('; ')})`,
      };
    }

    if (invalid.isValid) {
      return {
        ...common,
        status: 'unexpected-skip',
        observed: null,
        reason: `unexpected-skip: invalid mutation (${spec.invalidMutation}) returned isValid=true`,
      };
    }

    return {
      ...common,
      status: 'observed',
      observed: false,
      reason: null,
    };
  });

  return aggregateCellObservations(
    'skip',
    family,
    verifierClass,
    javaPin,
    observations,
  );
}

/**
 * Probe `showUnderweightEntity` for `(family, verifierClass)` by exercising
 * every concrete subtype's real production source-to-validator pipeline with:
 * - exact-weight valid `baseline` (must pass),
 * - `overweight` source mutation beyond `javaMaxOverweight` (must fail to prove
 *   real weight validation actually runs on the source path), and
 * - `underweight` source mutation beyond `javaMinUnderweight` (accept -> false,
 *   reject -> true).
 */
export function probeCellShowUnderweight(
  family: string,
  verifierClass: string,
  options: IBehaviorProbeOptions = {},
): IBehaviorCellResult<ISubtypeUnderweightObservation> {
  const cellId = `${family}/${verifierClass}`;
  if (verifierClass === 'TestInfantry') {
    return emptyCellResult(
      'showUnderweightEntity',
      family,
      verifierClass,
      'inapplicable',
      null,
      'inapplicable: TestInfantry.correctEntity (TestInfantry.java:176-190, pin 48fcb2f64) never calls correctWeight on the verdict path',
    );
  }

  const javaPin =
    BEHAVIOR_RULE_PINS.showUnderweightEntity[verifierClass] ?? null;
  if (!isBehaviorCellId(cellId) || !javaPin) {
    return emptyCellResult(
      'showUnderweightEntity',
      family,
      verifierClass,
      'drift',
      javaPin,
      `unknown cell ${cellId} not in pinned behavior classification`,
    );
  }

  const minUnder = resolveJavaNumericOption(
    options.javaOptions,
    'getMinUnderweight',
    DEFAULT_MIN_UNDERWEIGHT[verifierClass] ?? 1,
  );
  if (!minUnder.ok) {
    return emptyCellResult(
      'showUnderweightEntity',
      family,
      verifierClass,
      'drift',
      javaPin,
      minUnder.reason,
    );
  }

  const maxOver = resolveJavaNumericOption(
    options.javaOptions,
    'getMaxOverweight',
    DEFAULT_MAX_OVERWEIGHT[verifierClass] ?? 0.25,
  );
  if (!maxOver.ok) {
    return emptyCellResult(
      'showUnderweightEntity',
      family,
      verifierClass,
      'drift',
      javaPin,
      maxOver.reason,
    );
  }

  const catalogFailure = checkCatalogForCell(
    'showUnderweightEntity',
    family,
    verifierClass,
    javaPin,
    options.checkCatalog ?? defaultCheckCatalog,
  );
  if (catalogFailure) return catalogFailure;

  const evaluate = options.evaluate ?? evaluateProductionDesign;
  const specs = CELL_DESIGN_SPECS[cellId];
  const observations: ISubtypeUnderweightObservation[] = specs.map((spec) => {
    const baseline = evaluate({
      family,
      verifierClass,
      subtype: spec.subtype,
      variant: 'baseline',
      spec,
    });
    const underweight = evaluate({
      family,
      verifierClass,
      subtype: spec.subtype,
      variant: 'underweight',
      spec,
    });
    const overweight = evaluate({
      family,
      verifierClass,
      subtype: spec.subtype,
      variant: 'overweight',
      spec,
    });

    const common = {
      subtype: spec.subtype,
      expectedHandler: spec.expectedHandler,
      owner: spec.owner,
      baseline,
      underweight,
      overweight,
      designTons: spec.designTons,
      underweightDeltaTons: spec.underweightDeltaTons,
      overweightDeltaTons: spec.overweightDeltaTons,
      javaMinUnderweight: minUnder.value,
      javaMaxOverweight: maxOver.value,
    };

    if (spec.underweightDeltaTons <= minUnder.value) {
      return {
        ...common,
        status: 'drift',
        observed: null,
        reason: `probe underweight delta (${spec.underweightDeltaTons} t) does not exceed javaOptions.getMinUnderweight (${minUnder.value} t)`,
      };
    }

    if (spec.overweightDeltaTons <= maxOver.value) {
      return {
        ...common,
        status: 'drift',
        observed: null,
        reason: `probe overweight delta (${spec.overweightDeltaTons} t) does not exceed javaOptions.getMaxOverweight (${maxOver.value} t)`,
      };
    }

    const integrity = checkOutcomesIntegrity(spec.subtype, [
      ['baseline', baseline],
      ['overweight', overweight],
      ['underweight', underweight],
    ]);
    if (integrity) {
      return {
        ...common,
        status: integrity.status,
        observed: null,
        reason: integrity.reason,
      };
    }

    if (!baseline.isValid) {
      return {
        ...common,
        status: 'refusal',
        observed: null,
        reason: `exact-weight baseline rejected (${baseline.errors.join('; ')})`,
      };
    }

    if (overweight.isValid) {
      return {
        ...common,
        status: 'unsupported-fallback',
        observed: null,
        reason: `no source weight check enforced: overweight +${spec.overweightDeltaTons} t mutation returned isValid=true (fallback totalWeight or omitted weight validation)`,
      };
    }

    return {
      ...common,
      status: 'observed',
      observed: !underweight.isValid,
      reason: null,
    };
  });

  return aggregateCellObservations(
    'showUnderweightEntity',
    family,
    verifierClass,
    javaPin,
    observations,
  );
}

/**
 * Adapter returning `unit-construction-settings.ts`'s `LocalSetting` contract
 * (`{ value, owner } | { gap }`) for `skip` and `showUnderweightEntity`.
 */
export function behaviorLocalSetting(
  key: BehaviorSettingKey,
  ctx: Pick<ISettingContext, 'family' | 'verifierClass' | 'javaOptions'>,
  options: IBehaviorProbeOptions = {},
): LocalSetting {
  const merged: IBehaviorProbeOptions = {
    ...options,
    javaOptions: options.javaOptions ?? ctx.javaOptions,
  };
  const result =
    key === 'skip'
      ? probeCellSkip(ctx.family, ctx.verifierClass, merged)
      : probeCellShowUnderweight(ctx.family, ctx.verifierClass, merged);

  return toBehaviorLocalSetting(key, ctx.family, ctx.verifierClass, result);
}

/** Probe every pinned `(family, verifierClass)` cell for both `skip` and `showUnderweightEntity`. */
export function probeAllBehaviorCells(options: IBehaviorProbeOptions = {}): {
  readonly skip: Record<
    BehaviorCellId,
    IBehaviorCellResult<ISubtypeSkipObservation>
  >;
  readonly showUnderweightEntity: Record<
    BehaviorCellId,
    IBehaviorCellResult<ISubtypeUnderweightObservation>
  >;
} {
  return {
    skip: probeCellsById(BEHAVIOR_CELL_IDS, (family, verifierClass) =>
      probeCellSkip(family, verifierClass, options),
    ),
    showUnderweightEntity: probeCellsById(
      BEHAVIOR_CELL_IDS,
      (family, verifierClass) =>
        probeCellShowUnderweight(family, verifierClass, options),
    ),
  };
}
