import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  ICombatRangeHex,
  ICombatWeaponRangeOption,
  IToHitCalculation,
  IWeaponAttackData,
} from '@/types/gameplay';

import {
  calculationStage,
  summarizeCalculations,
  type ICalculationStage,
} from '@/utils/validation/calculationAudit';

import type {
  IRangedAttackEnrichmentInfo,
  IRangedAttackWeaponAudit,
  RangedAttackEnrichmentMode,
  WeaponDeclarationEnrichmentMode,
} from './calculationAudit.types';

import {
  buildSumToFinalTnStage,
  compareModifierBreakdowns,
  parseModifierBreakdown,
  sanitizeWeaponStageSegment,
  type IParsedModifierBreakdown,
} from './calculationAudit.modifiers';

interface IWeaponAttackDataWithRangeBracket extends IWeaponAttackData {
  readonly rangeBracket?: string;
}

function readOptionalRangeBracket(
  weaponAttack: IWeaponAttackData,
): string | undefined {
  const candidate = (weaponAttack as IWeaponAttackDataWithRangeBracket)
    .rangeBracket;
  return typeof candidate === 'string' ? candidate : undefined;
}

export function collectOrderedWeaponIds(options: {
  readonly declared?: IAttackDeclaredPayload;
  readonly projection?: ICombatRangeHex;
  readonly weaponCalculations?: Readonly<Record<string, IToHitCalculation>>;
  readonly resolved?: readonly IAttackResolvedPayload[];
}): readonly string[] {
  const { declared, projection, weaponCalculations, resolved } = options;
  const ids: string[] = [];
  const seen = new Set<string>();
  const add = (weaponId: string): void => {
    if (!seen.has(weaponId)) {
      seen.add(weaponId);
      ids.push(weaponId);
    }
  };

  if (declared) {
    for (const weaponId of declared.weapons) add(weaponId);
    for (const entry of declared.weaponAttacks ?? []) add(entry.weaponId);
  } else if (projection) {
    for (const option of projection.weaponRangeOptions) {
      if (option.available) add(option.weaponId);
    }
  }

  for (const weaponId of Object.keys(weaponCalculations ?? {})) {
    add(weaponId);
  }
  for (const entry of resolved ?? []) {
    add(entry.weaponId);
  }
  return ids;
}

export function buildWeaponStagePrefixes(
  weaponIds: readonly string[],
): ReadonlyMap<string, string> {
  const used = new Map<string, number>();
  const prefixes = new Map<string, string>();
  for (const weaponId of weaponIds) {
    const baseSegment = sanitizeWeaponStageSegment(weaponId);
    const count = used.get(baseSegment) ?? 0;
    used.set(baseSegment, count + 1);
    const segment = count === 0 ? baseSegment : `${baseSegment}_${count + 1}`;
    prefixes.set(weaponId, `attack.weapon.${segment}`);
  }
  return prefixes;
}

function classifyWeaponDeclaration(options: {
  readonly weaponId: string;
  readonly declared: IAttackDeclaredPayload;
  readonly declaredVolleyBreakdown: IParsedModifierBreakdown;
  readonly weaponAttack: IWeaponAttackData | undefined;
}): {
  readonly mode: WeaponDeclarationEnrichmentMode;
  readonly absentOptionalFields: readonly string[];
  readonly effectiveBreakdown: IParsedModifierBreakdown;
  readonly effectiveToHit: number | undefined;
  readonly missingReason?: string;
} {
  const { weaponId, declared, declaredVolleyBreakdown, weaponAttack } = options;
  if (!weaponAttack) {
    return {
      mode: 'missing-weapon-entry',
      absentOptionalFields: [],
      effectiveBreakdown: parseModifierBreakdown(undefined),
      effectiveToHit: undefined,
      missingReason: `Weapon "${weaponId}" missing from AttackDeclared.weaponAttacks`,
    };
  }

  const absentOptionalFields: string[] = [];
  if (weaponAttack.mode === undefined) {
    absentOptionalFields.push(`weaponAttacks[${weaponId}].mode`);
  }
  if (readOptionalRangeBracket(weaponAttack) === undefined) {
    absentOptionalFields.push(`weaponAttacks[${weaponId}].rangeBracket`);
  }
  const hasExplicitTn = weaponAttack.toHitNumber !== undefined;
  const hasExplicitMods = weaponAttack.modifiers !== undefined;
  if (!hasExplicitTn) {
    absentOptionalFields.push(`weaponAttacks[${weaponId}].toHitNumber`);
  }
  if (!hasExplicitMods) {
    absentOptionalFields.push(`weaponAttacks[${weaponId}].modifiers`);
  }

  if (hasExplicitTn && hasExplicitMods) {
    return {
      mode: 'explicit',
      absentOptionalFields,
      effectiveBreakdown: parseModifierBreakdown(weaponAttack.modifiers),
      effectiveToHit: weaponAttack.toHitNumber,
    };
  }

  if (!hasExplicitTn && !hasExplicitMods) {
    return {
      mode: 'compact-inherited',
      absentOptionalFields,
      effectiveBreakdown: declaredVolleyBreakdown,
      effectiveToHit: declared.toHitNumber,
    };
  }

  if (hasExplicitTn && !hasExplicitMods) {
    return {
      mode: 'partial-missing-modifiers',
      absentOptionalFields,
      effectiveBreakdown: parseModifierBreakdown(undefined),
      effectiveToHit: weaponAttack.toHitNumber,
      missingReason: `Weapon "${weaponId}" declares explicit toHitNumber without per-weapon modifiers`,
    };
  }

  return {
    mode: 'partial-missing-to-hit',
    absentOptionalFields,
    effectiveBreakdown: parseModifierBreakdown(weaponAttack.modifiers),
    effectiveToHit: declared.toHitNumber,
  };
}

export function auditSingleWeapon(options: {
  readonly weaponId: string;
  readonly stagePrefix: string;
  readonly weaponCalc?: IToHitCalculation;
  readonly projection?: ICombatRangeHex;
  readonly projOption?: ICombatWeaponRangeOption;
  readonly declared?: IAttackDeclaredPayload;
  readonly declaredVolleyBreakdown?: IParsedModifierBreakdown;
  readonly weaponAttack?: IWeaponAttackData;
  readonly resolved?: readonly IAttackResolvedPayload[];
  readonly resolvedWeapon?: IAttackResolvedPayload;
}): IRangedAttackWeaponAudit | undefined {
  const {
    weaponId,
    stagePrefix,
    weaponCalc,
    projection,
    projOption,
    declared,
    declaredVolleyBreakdown,
    weaponAttack,
    resolved,
    resolvedWeapon,
  } = options;
  const stages: ICalculationStage[] = [];
  const calcBreakdown = weaponCalc
    ? parseModifierBreakdown(weaponCalc.modifiers)
    : undefined;
  const projBreakdown = projOption
    ? parseModifierBreakdown(projOption.toHitModifiers)
    : undefined;

  if (weaponCalc && calcBreakdown && projection) {
    stages.push(
      ...compareModifierBreakdowns({
        prefix: `${stagePrefix}.projection`,
        expected: calcBreakdown,
        actual: projBreakdown ?? parseModifierBreakdown(undefined),
        expectedLabel: `calculator (${weaponId})`,
        actualLabel: `projection (${weaponId})`,
        missingActualReason: `Weapon "${weaponId}" missing projected modifiers`,
      }),
      calculationStage({
        id: `${stagePrefix}.projection.final_tn`,
        unit: 'TN',
        rule: `Compare per-weapon final target number for "${weaponId}" from calculator to projection`,
        policy: 'integer',
        expected: weaponCalc.finalToHit,
        actual: projOption?.toHitNumber,
      }),
    );
  }

  if (projection) {
    if (projOption && projBreakdown) {
      stages.push(
        buildSumToFinalTnStage({
          id: `${stagePrefix}.projection.sum_to_final_tn`,
          layerLabel: `projection (${weaponId})`,
          breakdown: projBreakdown,
          finalToHit: projOption.toHitNumber,
        }),
      );
    } else if (!weaponCalc) {
      stages.push(
        calculationStage({
          id: `${stagePrefix}.projection.final_tn`,
          unit: 'TN',
          rule: `Verify weapon "${weaponId}" is present in projection.weaponRangeOptions`,
          policy: 'integer',
          expected: weaponAttack?.toHitNumber ?? declared?.toHitNumber,
          actual: undefined,
          reason: `Weapon "${weaponId}" missing from projection.weaponRangeOptions`,
        }),
      );
    }
  }

  let declarationEnrichment: WeaponDeclarationEnrichmentMode | undefined;
  let absentOptionalFields: readonly string[] = [];
  let effectiveDeclaredTn: number | undefined;

  if (declared && declaredVolleyBreakdown) {
    const classified = classifyWeaponDeclaration({
      weaponId,
      declared,
      declaredVolleyBreakdown,
      weaponAttack,
    });
    declarationEnrichment = classified.mode;
    absentOptionalFields = classified.absentOptionalFields;
    effectiveDeclaredTn = classified.effectiveToHit;

    const reference =
      projOption && projBreakdown
        ? {
            label: `projection (${weaponId})`,
            breakdown: projBreakdown,
            finalToHit: projOption.toHitNumber,
          }
        : weaponCalc && calcBreakdown
          ? {
              label: `calculator (${weaponId})`,
              breakdown: calcBreakdown,
              finalToHit: weaponCalc.finalToHit,
            }
          : undefined;

    if (reference) {
      stages.push(
        ...compareModifierBreakdowns({
          prefix: `${stagePrefix}.declared`,
          expected: reference.breakdown,
          actual: classified.effectiveBreakdown,
          expectedLabel: reference.label,
          actualLabel: `AttackDeclared (${weaponId})`,
          missingActualReason: classified.missingReason,
        }),
        calculationStage({
          id: `${stagePrefix}.declared.final_tn`,
          unit: 'TN',
          rule: `Compare per-weapon target number for "${weaponId}" from ${reference.label} to AttackDeclared`,
          policy: 'integer',
          expected: reference.finalToHit,
          actual: classified.effectiveToHit,
          ...(classified.effectiveToHit === undefined &&
          classified.missingReason
            ? { reason: classified.missingReason }
            : {}),
        }),
      );
    } else {
      stages.push(
        calculationStage({
          id: `${stagePrefix}.declared.base`,
          unit: 'modifier',
          rule: `Verify AttackDeclared per-weapon base gunnery modifier for "${weaponId}"`,
          policy: 'integer',
          expected: classified.effectiveBreakdown.base,
          actual: classified.effectiveBreakdown.base,
          ...(classified.missingReason
            ? { reason: classified.missingReason }
            : {}),
        }),
        calculationStage({
          id: `${stagePrefix}.declared.final_tn`,
          unit: 'TN',
          rule: `Verify AttackDeclared per-weapon target number for "${weaponId}"`,
          policy: 'integer',
          expected: classified.effectiveToHit,
          actual: classified.effectiveToHit,
          ...(classified.missingReason
            ? { reason: classified.missingReason }
            : {}),
        }),
      );
    }

    if (classified.mode !== 'missing-weapon-entry') {
      stages.push(
        buildSumToFinalTnStage({
          id: `${stagePrefix}.declared.sum_to_final_tn`,
          layerLabel: `AttackDeclared (${weaponId})`,
          breakdown: classified.effectiveBreakdown,
          finalToHit: classified.effectiveToHit,
          reason: classified.missingReason,
        }),
      );
    }
  }

  if (resolved !== undefined) {
    const expectedResolvedTn = declared
      ? effectiveDeclaredTn
      : (projOption?.toHitNumber ?? weaponCalc?.finalToHit);
    stages.push(
      calculationStage({
        id: `${stagePrefix}.resolved.to_hit`,
        unit: 'TN',
        rule: `Compare authoritative AttackResolved target number for "${weaponId}"`,
        policy: 'integer',
        expected: expectedResolvedTn,
        actual: resolvedWeapon?.toHitNumber,
        ...(resolvedWeapon !== undefined
          ? { inputs: { roll: resolvedWeapon.roll } }
          : { reason: `No AttackResolved event for weapon "${weaponId}"` }),
      }),
    );
  }

  if (stages.length === 0) return undefined;
  return {
    weaponId,
    stagePrefix,
    ...(declarationEnrichment !== undefined ? { declarationEnrichment } : {}),
    absentOptionalFields,
    stages,
    summary: summarizeCalculations(stages),
  };
}

export function summarizeEnrichment(options: {
  readonly declared: IAttackDeclaredPayload;
  readonly weaponAudits: readonly IRangedAttackWeaponAudit[];
}): IRangedAttackEnrichmentInfo {
  const { declared, weaponAudits } = options;
  const absentOptionalFields: string[] = [];
  if (declared.range === undefined) {
    absentOptionalFields.push('range');
  }
  const perWeapon: Record<string, WeaponDeclarationEnrichmentMode> = {};
  for (const weapon of weaponAudits) {
    if (weapon.declarationEnrichment !== undefined) {
      perWeapon[weapon.weaponId] = weapon.declarationEnrichment;
    }
    absentOptionalFields.push(...weapon.absentOptionalFields);
  }

  const modes = Object.values(perWeapon);
  let mode: RangedAttackEnrichmentMode;
  if (
    modes.length === 0 ||
    modes.every((entry) => entry === 'missing-weapon-entry')
  ) {
    mode = 'none';
  } else if (
    absentOptionalFields.length === 0 &&
    modes.every((entry) => entry === 'explicit')
  ) {
    mode = 'full';
  } else if (
    declared.range === undefined &&
    modes.every((entry) => entry === 'compact-inherited')
  ) {
    mode = 'compact';
  } else {
    mode = 'partial';
  }

  return { mode, absentOptionalFields, perWeapon };
}
