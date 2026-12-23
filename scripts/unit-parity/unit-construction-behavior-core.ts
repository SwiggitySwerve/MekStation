/**
 * Shared probe core for behavioral construction-validator probes (`skip`,
 * `showUnderweightEntity`, `showCorrectArmor`, `showCorrectCritical`, and
 * `showFailedEquip`).
 *
 * Single owner for:
 * - outcome integrity and control checks,
 * - cell observation aggregation and precedence,
 * - `LocalSetting` and multi-cell dispatch helpers,
 * - BLK handler parse/validate execution, and
 * - BLK/spec mutation helpers derived from `CELL_DESIGN_SPECS`.
 */
import type { IRawSerializedUnit } from '../../packages/engine/src/services/units/unitLoaderService';
import type {
  IBlkDesignSpec,
  IMechDesignSpec,
  ProbeVariant,
  SubtypeDesignSpec,
} from './unit-construction-behavior-designs';
import type { LocalSetting } from './unit-construction-settings';

import { BlkParserService } from '../../packages/engine/src/services/conversion/BlkParserService';
import {
  areHandlersInitialized,
  initializeUnitTypeHandlers,
} from '../../packages/engine/src/services/units/handlers/initializeHandlers';
import { getUnitTypeRegistry } from '../../packages/engine/src/services/units/UnitTypeRegistry';

export interface IRulePin {
  readonly megamekCommit: string;
  readonly site: string;
  readonly xmlSite: string;
}

export type BehaviorProbeStatus =
  | 'observed'
  | 'unexpected-skip'
  | 'refusal'
  | 'unsupported-fallback'
  | 'drift'
  | 'inapplicable';

export interface IValidationOutcome {
  readonly stage:
    | 'ok'
    | 'parse-error'
    | 'handler-unavailable'
    | 'handler-drift'
    | 'exception';
  readonly isValid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly handlerName: string | null;
  readonly parsedFailedEquipment?: readonly string[];
  readonly failure?: string;
}

export interface IEvaluationRequest {
  readonly validationYear?: number;
  readonly family: string;
  readonly verifierClass: string;
  readonly subtype: string;
  readonly variant: ProbeVariant;
  readonly spec: SubtypeDesignSpec;
}

export interface ICatalogCheckResult {
  readonly ok: boolean;
  readonly reason?: string;
}

export type CatalogCheckFn = () => ICatalogCheckResult;

export interface IBaseSubtypeObservation<
  TStatus extends string = Exclude<BehaviorProbeStatus, 'inapplicable'>,
> {
  readonly subtype: string;
  readonly owner: string;
  readonly status: TStatus;
  readonly observed: boolean | null;
  readonly reason: string | null;
}

export interface ICellProbeResult<
  TKey extends string,
  TStatus extends string,
  TObs,
> {
  readonly key: TKey;
  readonly family: string;
  readonly verifierClass: string;
  readonly status: TStatus;
  readonly value: boolean | null;
  readonly owner: string | null;
  readonly javaPin: IRulePin | null;
  readonly reason: string | null;
  readonly observations: readonly TObs[];
}

export const BASE_STATUS_PRECEDENCE: readonly Exclude<
  BehaviorProbeStatus,
  'inapplicable'
>[] = [
  'drift',
  'refusal',
  'unexpected-skip',
  'unsupported-fallback',
  'observed',
];

export function combineOwners(owners: readonly string[]): string {
  return [...new Set(owners)].join(' ; ');
}

export function emptyCellResult<TKey extends string, TStatus extends string>(
  key: TKey,
  family: string,
  verifierClass: string,
  status: TStatus,
  javaPin: IRulePin | null,
  reason: string,
): ICellProbeResult<TKey, TStatus, never> {
  return {
    key,
    family,
    verifierClass,
    status,
    value: null,
    owner: null,
    javaPin,
    reason,
    observations: [],
  };
}

export function checkCatalogForCell<TKey extends string>(
  key: TKey,
  family: string,
  verifierClass: string,
  javaPin: IRulePin,
  checkCatalog: CatalogCheckFn,
): ICellProbeResult<TKey, 'unsupported-fallback', never> | null {
  const catalog = checkCatalog();
  if (catalog.ok) return null;
  return emptyCellResult(
    key,
    family,
    verifierClass,
    'unsupported-fallback',
    javaPin,
    catalog.reason ?? 'equipment catalog unavailable',
  );
}

export function classifyOutcomeIntegrity(
  outcome: IValidationOutcome,
  label: string,
): { readonly status: 'refusal' | 'drift'; readonly reason: string } | null {
  if (outcome.stage === 'handler-drift') {
    return {
      status: 'drift',
      reason: outcome.failure ?? `${label}: handler dispatch drift`,
    };
  }
  if (outcome.stage !== 'ok') {
    return {
      status: 'refusal',
      reason: outcome.failure ?? `${label}: failed at stage ${outcome.stage}`,
    };
  }
  if (outcome.isValid !== (outcome.errors.length === 0)) {
    return {
      status: 'drift',
      reason: `${label}: inconsistent validator verdict (isValid=${String(outcome.isValid)} with ${outcome.errors.length} error(s))`,
    };
  }
  return null;
}

export function checkOutcomesIntegrity(
  subtype: string,
  entries: ReadonlyArray<readonly [string, IValidationOutcome]>,
): { readonly status: 'refusal' | 'drift'; readonly reason: string } | null {
  for (const [label, outcome] of entries) {
    const check = classifyOutcomeIntegrity(outcome, `${subtype} ${label}`);
    if (check) return check;
  }
  return null;
}

export function checkValidControlOutcome(
  outcome: IValidationOutcome,
  label: string,
  rejectedReason: (errors: readonly string[]) => string,
): { readonly status: 'refusal' | 'drift'; readonly reason: string } | null {
  const integrity = classifyOutcomeIntegrity(outcome, label);
  if (integrity) return integrity;
  if (!outcome.isValid) {
    return {
      status: 'refusal',
      reason: rejectedReason(outcome.errors),
    };
  }
  return null;
}

export function aggregateCellObservations<
  TKey extends string,
  TNonInapplicableStatus extends string,
  TObs extends IBaseSubtypeObservation<TNonInapplicableStatus>,
>(
  key: TKey,
  family: string,
  verifierClass: string,
  javaPin: IRulePin,
  observations: readonly TObs[],
  options: {
    readonly statusPrecedence?: readonly TNonInapplicableStatus[];
    readonly requiredValue?: boolean;
  } = {},
): ICellProbeResult<TKey, TNonInapplicableStatus | 'inapplicable', TObs> {
  const precedence = (options.statusPrecedence ??
    BASE_STATUS_PRECEDENCE) as readonly TNonInapplicableStatus[];
  const nonObserved = observations.filter((obs) => obs.status !== 'observed');
  if (nonObserved.length > 0) {
    const status =
      precedence.find((candidate) =>
        nonObserved.some((obs) => obs.status === candidate),
      ) ?? ('drift' as TNonInapplicableStatus);
    const reasons = nonObserved.map(
      (obs) => `${obs.subtype} (${obs.status}): ${obs.reason ?? 'unknown'}`,
    );
    return {
      key,
      family,
      verifierClass,
      status,
      value: null,
      owner: null,
      javaPin,
      reason: reasons.join(' | '),
      observations,
    };
  }

  const values = new Set(observations.map((obs) => obs.observed));
  if (
    values.size !== 1 ||
    (options.requiredValue !== undefined &&
      observations[0]?.observed !== options.requiredValue)
  ) {
    const summary = observations
      .map((obs) => `${obs.subtype}=${String(obs.observed)}`)
      .join(', ');
    return {
      key,
      family,
      verifierClass,
      status: 'drift' as TNonInapplicableStatus,
      value: null,
      owner: null,
      javaPin,
      reason: `subtype disagreement inside ${family}/${verifierClass}: ${summary}`,
      observations,
    };
  }

  const value = observations[0]?.observed ?? null;
  if (value === null) {
    return {
      key,
      family,
      verifierClass,
      status: 'drift' as TNonInapplicableStatus,
      value: null,
      owner: null,
      javaPin,
      reason: `no subtype observations produced for ${family}/${verifierClass}`,
      observations,
    };
  }

  return {
    key,
    family,
    verifierClass,
    status: 'observed' as TNonInapplicableStatus,
    value,
    owner: combineOwners(observations.map((obs) => obs.owner)),
    javaPin,
    reason: null,
    observations,
  };
}

export function toBehaviorLocalSetting(
  key: string,
  family: string,
  verifierClass: string,
  result: {
    readonly status: string;
    readonly value: boolean | null;
    readonly owner: string | null;
    readonly reason: string | null;
  },
): LocalSetting {
  if (result.status === 'observed' && result.value !== null && result.owner) {
    return { value: result.value, owner: result.owner };
  }
  return {
    gap: `${result.status}: ${result.reason ?? `unable to observe ${key} for ${family}/${verifierClass}`}`,
  };
}

export function probeCellsById<TCellId extends string, TResult>(
  cellIds: readonly TCellId[],
  probe: (family: string, verifierClass: string) => TResult,
): Record<TCellId, TResult> {
  const results = {} as Record<TCellId, TResult>;
  for (const cellId of cellIds) {
    const [family, verifierClass] = cellId.split('/');
    results[cellId] = probe(family, verifierClass);
  }
  return results;
}

export function withVariantPayload(
  spec: SubtypeDesignSpec,
  slot: 'baseline' | 'underweight' | 'invalid',
  payload: IRawSerializedUnit | string,
): SubtypeDesignSpec {
  if (spec.kind === 'mech') {
    if (typeof payload === 'string')
      throw new Error('Expected a parsed Mech design');
    const mutated: IMechDesignSpec = {
      ...spec,
      [slot]: payload,
    };
    return mutated;
  }
  if (typeof payload !== 'string') throw new Error('Expected BLK text');
  const mutated: IBlkDesignSpec = {
    ...spec,
    [slot]: payload,
  };
  return mutated;
}

export function evaluateBlkDesign(
  spec: IBlkDesignSpec,
  variant: ProbeVariant,
  suppliedFailedEquipment?: readonly string[],
  validationYear?: number,
): IValidationOutcome {
  try {
    const blkText = spec[variant];
    const parsedDoc = new BlkParserService().parse(blkText);
    if (!parsedDoc.success) {
      return {
        stage: 'parse-error',
        isValid: false,
        errors: parsedDoc.error.errors,
        warnings: parsedDoc.error.warnings,
        handlerName: null,
        failure: `BLK parse failed: ${parsedDoc.error.errors.join('; ')}`,
      };
    }
    if (!areHandlersInitialized()) initializeUnitTypeHandlers();
    const handler = getUnitTypeRegistry().getHandlerForDocument(
      parsedDoc.data.document,
    );
    if (!handler) {
      return {
        stage: 'handler-unavailable',
        isValid: false,
        errors: [],
        warnings: [],
        handlerName: null,
        failure: `No handler registered for ${parsedDoc.data.document.unitType}`,
      };
    }
    const actualHandler = handler.constructor.name;
    if (actualHandler !== spec.expectedHandler) {
      return {
        stage: 'handler-drift',
        isValid: false,
        errors: [],
        warnings: [],
        handlerName: actualHandler,
        failure: `handler dispatch drift: expected ${spec.expectedHandler}, got ${actualHandler}`,
      };
    }
    const parsedUnit = handler.parse(parsedDoc.data.document);
    if (!parsedUnit.success) {
      return {
        stage: 'parse-error',
        isValid: false,
        errors: parsedUnit.error.errors,
        warnings: parsedUnit.error.warnings,
        handlerName: actualHandler,
        failure: `handler.parse failed: ${parsedUnit.error.errors.join('; ')}`,
      };
    }
    const parsedFailedEquipment = parsedUnit.data.unit.failedEquipment
      ? [...parsedUnit.data.unit.failedEquipment]
      : [];
    const unit = suppliedFailedEquipment
      ? {
          ...parsedUnit.data.unit,
          failedEquipment: [...suppliedFailedEquipment],
        }
      : parsedUnit.data.unit;
    const validated = handler.validate(unit, { validationYear });
    return {
      stage: 'ok',
      isValid: validated.isValid,
      errors: validated.errors,
      warnings: validated.warnings,
      handlerName: actualHandler,
      parsedFailedEquipment,
    };
  } catch (error) {
    return {
      stage: 'exception',
      isValid: false,
      errors: [],
      warnings: [],
      handlerName: null,
      failure: String(error),
    };
  }
}

// --- BLK text mutation helpers (strictly derived from CELL_DESIGN_SPECS) ---

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function replaceBlkTag(
  blkText: string,
  tag: string,
  lines: readonly string[],
  probeLabel: string,
): string {
  const escaped = escapeRegExp(tag);
  const pattern = new RegExp(
    `<${escaped}>\\r?\\n[\\s\\S]*?\\r?\\n</${escaped}>`,
  );
  if (!pattern.test(blkText)) {
    throw new Error(
      `BLK ${probeLabel} probe mutation failed: missing <${tag}> tag`,
    );
  }
  return blkText.replace(pattern, `<${tag}>\n${lines.join('\n')}\n</${tag}>`);
}

export function removeBlkTag(
  blkText: string,
  tag: string,
  probeLabel: string,
): string {
  const escaped = escapeRegExp(tag);
  const pattern = new RegExp(
    `\\r?\\n\\r?\\n<${escaped}>\\r?\\n[\\s\\S]*?\\r?\\n</${escaped}>`,
  );
  if (!pattern.test(blkText)) {
    throw new Error(
      `BLK ${probeLabel} probe mutation failed: missing <${tag}> tag`,
    );
  }
  return blkText.replace(pattern, '');
}

export function replaceBlkTransporterPrefix(
  blkText: string,
  prefix: string,
  replacement: string,
  probeLabel: string,
): string {
  const escaped = escapeRegExp(prefix);
  const pattern = new RegExp(`^${escaped}[^\\r\\n]*$`, 'm');
  if (!pattern.test(blkText)) {
    throw new Error(
      `BLK ${probeLabel} probe mutation failed: missing transporter "${prefix}"`,
    );
  }
  return blkText.replace(pattern, replacement);
}

export function appendToBlkBlock(
  blkText: string,
  tagName: string,
  itemLine: string,
): string {
  const closing = `</${tagName}>`;
  if (blkText.includes(closing)) {
    return blkText.replace(closing, `${itemLine}\n${closing}`);
  }
  return `${blkText.trimEnd()}\n\n<${tagName}>\n${itemLine}\n</${tagName}>\n`;
}
