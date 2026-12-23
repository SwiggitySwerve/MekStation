/**
 * Shared 4-variant boundary-limit probe runner for `showCorrectArmor` and
 * `showCorrectCritical`.
 *
 * Exercises every concrete subtype in a consumer cell against:
 * - untouched `CELL_DESIGN_SPECS` `baseline` (must pass),
 * - `atLimit` boundary control with matching headroom (must pass),
 * - `overweight` liveness control (must fail to prove validation ran), and
 * - mass-legal `overLimit` mutation (+1 over limit) with domain-specific error
 *   attribution so unrelated rejections fail closed.
 */
import type { IRawSerializedUnit } from '../../packages/engine/src/services/units/unitLoaderService';
import type {
  BehaviorProbeStatus,
  CatalogCheckFn,
  IBaseSubtypeObservation,
  ICellProbeResult,
  IEvaluationRequest,
  IRulePin,
  IValidationOutcome,
} from './unit-construction-behavior-core';
import type {
  CELL_DESIGN_SPECS,
  SubtypeDesignSpec,
} from './unit-construction-behavior-designs';

import {
  aggregateCellObservations,
  checkCatalogForCell,
  checkOutcomesIntegrity,
  emptyCellResult,
  withVariantPayload,
} from './unit-construction-behavior-core';

export type BoundaryProbeVariant =
  | 'baseline'
  | 'atLimit'
  | 'overLimit'
  | 'overweight';

export interface IBoundaryEvaluationRequest {
  readonly family: string;
  readonly verifierClass: string;
  readonly subtype: string;
  readonly variant: BoundaryProbeVariant;
  readonly request: IEvaluationRequest;
}

export interface IBoundaryBehaviorProbeOptions {
  readonly checkCatalog?: CatalogCheckFn;
  readonly evaluate?: (req: IBoundaryEvaluationRequest) => IValidationOutcome;
}

export interface ISubtypeBoundaryProbeDesign {
  readonly subtype: string;
  readonly owner: string;
  readonly mutation: string;
  readonly spec: SubtypeDesignSpec;
  readonly atLimit: IRawSerializedUnit | string;
  readonly overLimit: IRawSerializedUnit | string;
}

export interface ISubtypeBoundarySpecBuilder {
  readonly owner: string;
  readonly mutation: string;
  readonly build: (spec: SubtypeDesignSpec) => {
    readonly atLimit: IRawSerializedUnit | string;
    readonly overLimit: IRawSerializedUnit | string;
  };
}

export interface IBoundaryObservationFields<
  TNonMatchStatus extends 'non-armor-rejection' | 'non-critical-rejection',
> extends IBaseSubtypeObservation<
  Exclude<BehaviorProbeStatus, 'inapplicable'> | TNonMatchStatus
> {
  readonly expectedHandler: string;
  readonly baseline: IValidationOutcome;
  readonly atLimit: IValidationOutcome;
  readonly overweight: IValidationOutcome;
  readonly overLimit: IValidationOutcome;
  readonly mutation: string;
}

type DesignCellId = keyof typeof CELL_DESIGN_SPECS;

export interface IBoundaryProbeConfig<
  TKey extends 'showCorrectArmor' | 'showCorrectCritical',
  TNonMatchStatus extends 'non-armor-rejection' | 'non-critical-rejection',
  TObs extends IBaseSubtypeObservation<
    Exclude<BehaviorProbeStatus, 'inapplicable'> | TNonMatchStatus
  >,
> {
  readonly key: TKey;
  readonly consumerCellIds: readonly DesignCellId[];
  readonly nonConsumerReasons: Partial<Readonly<Record<DesignCellId, string>>>;
  readonly rulePins: Readonly<Record<string, IRulePin>>;
  readonly cellSpecs: typeof CELL_DESIGN_SPECS;
  readonly builders: Readonly<Record<string, ISubtypeBoundarySpecBuilder>>;
  readonly probeName: string;
  readonly errorLabel: string;
  readonly nonMatchStatus: TNonMatchStatus;
  readonly nonMatchLabel: string;
  readonly isSpecificError: (message: string) => boolean;
  readonly defaultCheckCatalog: CatalogCheckFn;
  readonly evaluateProductionDesign: (
    req: IEvaluationRequest,
  ) => IValidationOutcome;
  readonly toObservation: (
    base: IBoundaryObservationFields<TNonMatchStatus>,
    matchedErrors: readonly string[],
    unmatchedErrors: readonly string[],
  ) => TObs;
}

export function buildSubtypeBoundaryProbeDesigns(
  cellId: DesignCellId,
  cellSpecs: typeof CELL_DESIGN_SPECS,
  builders: Readonly<Record<string, ISubtypeBoundarySpecBuilder>>,
  probeName: string,
): readonly ISubtypeBoundaryProbeDesign[] {
  const specs = cellSpecs[cellId];
  return specs.map((spec) => {
    const builder = builders[spec.subtype];
    if (!builder) {
      throw new Error(
        `No ${probeName} probe mutation builder registered for subtype ${spec.subtype}`,
      );
    }
    const { atLimit, overLimit } = builder.build(spec);
    return {
      subtype: spec.subtype,
      owner: builder.owner,
      mutation: builder.mutation,
      spec,
      atLimit,
      overLimit,
    };
  });
}

function buildBoundaryEvaluationRequest(
  family: string,
  verifierClass: string,
  design: ISubtypeBoundaryProbeDesign,
  variant: BoundaryProbeVariant,
): IBoundaryEvaluationRequest {
  if (variant === 'baseline' || variant === 'overweight') {
    return {
      family,
      verifierClass,
      subtype: design.subtype,
      variant,
      request: {
        family,
        verifierClass,
        subtype: design.subtype,
        variant,
        spec: design.spec,
      },
    };
  }
  const slot = variant === 'atLimit' ? 'underweight' : 'invalid';
  const payload = variant === 'atLimit' ? design.atLimit : design.overLimit;
  return {
    family,
    verifierClass,
    subtype: design.subtype,
    variant,
    request: {
      family,
      verifierClass,
      subtype: design.subtype,
      variant: slot,
      spec: withVariantPayload(design.spec, slot, payload),
    },
  };
}

export function probeBoundaryCell<
  TKey extends 'showCorrectArmor' | 'showCorrectCritical',
  TNonMatchStatus extends 'non-armor-rejection' | 'non-critical-rejection',
  TObs extends IBaseSubtypeObservation<
    Exclude<BehaviorProbeStatus, 'inapplicable'> | TNonMatchStatus
  >,
>(
  config: IBoundaryProbeConfig<TKey, TNonMatchStatus, TObs>,
  family: string,
  verifierClass: string,
  options: IBoundaryBehaviorProbeOptions = {},
): ICellProbeResult<TKey, BehaviorProbeStatus | TNonMatchStatus, TObs> {
  const cellId = `${family}/${verifierClass}`;
  if (Object.hasOwn(config.nonConsumerReasons, cellId)) {
    const reason = config.nonConsumerReasons[cellId as DesignCellId];
    return emptyCellResult(
      config.key,
      family,
      verifierClass,
      'inapplicable',
      null,
      `inapplicable: ${reason}`,
    );
  }

  const javaPin = config.rulePins[verifierClass] ?? null;
  if (
    !(config.consumerCellIds as readonly string[]).includes(cellId) ||
    !javaPin
  ) {
    return emptyCellResult(
      config.key,
      family,
      verifierClass,
      'drift',
      javaPin,
      `unknown cell ${cellId} not in pinned ${config.key} classification`,
    );
  }

  const catalogFailure = checkCatalogForCell(
    config.key,
    family,
    verifierClass,
    javaPin,
    options.checkCatalog ?? config.defaultCheckCatalog,
  );
  if (catalogFailure) return catalogFailure;

  const evaluate =
    options.evaluate ??
    ((req: IBoundaryEvaluationRequest) =>
      config.evaluateProductionDesign(req.request));
  const designs = buildSubtypeBoundaryProbeDesigns(
    cellId as DesignCellId,
    config.cellSpecs,
    config.builders,
    config.probeName,
  );

  const observations: TObs[] = designs.map((design) => {
    const baseline = evaluate(
      buildBoundaryEvaluationRequest(family, verifierClass, design, 'baseline'),
    );
    const atLimit = evaluate(
      buildBoundaryEvaluationRequest(family, verifierClass, design, 'atLimit'),
    );
    const overweight = evaluate(
      buildBoundaryEvaluationRequest(
        family,
        verifierClass,
        design,
        'overweight',
      ),
    );
    const overLimit = evaluate(
      buildBoundaryEvaluationRequest(
        family,
        verifierClass,
        design,
        'overLimit',
      ),
    );

    const matchedErrors = overLimit.errors.filter((err) =>
      config.isSpecificError(err),
    );
    const unmatchedErrors = overLimit.errors.filter(
      (err) => !config.isSpecificError(err),
    );

    const makeObs = (
      status: Exclude<BehaviorProbeStatus, 'inapplicable'> | TNonMatchStatus,
      observed: boolean | null,
      reason: string | null,
    ): TObs =>
      config.toObservation(
        {
          subtype: design.subtype,
          expectedHandler: design.spec.expectedHandler,
          owner: design.owner,
          status,
          observed,
          baseline,
          atLimit,
          overweight,
          overLimit,
          mutation: design.mutation,
          reason,
        },
        matchedErrors,
        unmatchedErrors,
      );

    const integrity = checkOutcomesIntegrity(design.subtype, [
      ['baseline', baseline],
      ['atLimit', atLimit],
      ['overweight', overweight],
      ['overLimit', overLimit],
    ]);
    if (integrity) {
      return makeObs(integrity.status, null, integrity.reason);
    }

    if (!baseline.isValid) {
      return makeObs(
        'refusal',
        null,
        `valid baseline rejected (${baseline.errors.join('; ')})`,
      );
    }

    if (!atLimit.isValid) {
      return makeObs(
        'refusal',
        null,
        `at-limit ${config.probeName} control rejected (${atLimit.errors.join('; ')})`,
      );
    }

    if (overweight.isValid) {
      return makeObs(
        'unexpected-skip',
        null,
        `unexpected-skip: overweight liveness control returned isValid=true; refusing to infer ${config.key}`,
      );
    }

    if (overLimit.isValid) {
      return makeObs('observed', false, null);
    }

    if (matchedErrors.length === 0 || unmatchedErrors.length > 0) {
      return makeObs(
        config.nonMatchStatus,
        null,
        matchedErrors.length === 0
          ? `over-limit design rejected without ${config.errorLabel} error (${overLimit.errors.join('; ')})`
          : `over-limit design contaminated by ${config.nonMatchLabel} error(s): ${unmatchedErrors.join('; ')}`,
      );
    }

    return makeObs('observed', true, null);
  });

  const statusPrecedence: readonly (
    | Exclude<BehaviorProbeStatus, 'inapplicable'>
    | TNonMatchStatus
  )[] = [
    'drift',
    'refusal',
    config.nonMatchStatus,
    'unexpected-skip',
    'unsupported-fallback',
    'observed',
  ];

  return aggregateCellObservations(
    config.key,
    family,
    verifierClass,
    javaPin,
    observations,
    { statusPrecedence },
  );
}
