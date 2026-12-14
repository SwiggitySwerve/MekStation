/**
 * Read-only opt-in calculation audit for ranged attacks.
 *
 * Traces actual calculator, ranged attack projection (`ICombatRangeHex`),
 * authoritative `AttackDeclared` (both enriched and raw compact complete-game
 * AI events), and `AttackResolved` observations across volley and per-weapon
 * stages using `src/utils/validation/calculationAudit.ts` (`attack.*` IDs,
 * integer `modifier` / `TN` units). Never mutates inputs, invents combat
 * formulas, or falls back to trusting aggregate totals.
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/rolls/TargetRoll.java:328-338` (integer
 *   additive modifier accumulation into target number)
 * - `megamek/src/megamek/common/RangeType.java:70-115` (per-weapon range
 *   brackets and minimum-range penalty)
 * - `megamek/src/megamek/common/actions/compute/ComputeAttackerToHitMods.java:423-451`,
 *   `megamek/src/megamek/common/LosEffects.java:1142-1157`, and
 *   `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:154-155,283-291`
 *   (upstream pilot wounds and partial-cover/hull-down behavior; MekStation v1
 *   defaults retain BattleMech +1/wound and hull-down +2 replacing +1 partial
 *   cover per `docs/audits/2026-12-12-mekstation-direction.md:312-314`).
 *
 * @spec openspec/changes/harden-unit-and-combat-rules/specs/to-hit-resolution/spec.md
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  ICombatRangeHex,
  IGameEvent,
  IToHitCalculation,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import {
  calculationStage,
  summarizeCalculations,
  type ICalculationStage,
} from '@/utils/validation/calculationAudit';

import type {
  IExtractedRangedAttackEvents,
  IRangedAttackCalculationAudit,
  IRangedAttackCalculationAuditInput,
  IRangedAttackEventsAuditInput,
  IRangedAttackEventsExtractInput,
  IRangedAttackWeaponAudit,
} from './calculationAudit.types';

import {
  buildSumToFinalTnStage,
  compareModifierBreakdowns,
  modifierValueByKey,
  parseModifierBreakdown,
  type IParsedModifierBreakdown,
} from './calculationAudit.modifiers';
import {
  auditSingleWeapon,
  buildWeaponStagePrefixes,
  collectOrderedWeaponIds,
  summarizeEnrichment,
} from './calculationAudit.weapons';

export type {
  IExtractedRangedAttackEvents,
  IRangedAttackCalculationAudit,
  IRangedAttackCalculationAuditInput,
  IRangedAttackEnrichmentInfo,
  IRangedAttackEventsAuditInput,
  IRangedAttackEventsExtractInput,
  IRangedAttackWeaponAudit,
  RangedAttackEnrichmentMode,
  RangedAttackModifierObservation,
  WeaponDeclarationEnrichmentMode,
} from './calculationAudit.types';

function isGameEvent(value: unknown): value is IGameEvent {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    'payload' in value
  );
}

function unwrapDeclaredPayload(
  input: IAttackDeclaredPayload | IGameEvent | undefined,
): IAttackDeclaredPayload | undefined {
  if (!input) return undefined;
  if (!isGameEvent(input)) return input;
  if (input.type !== GameEventType.AttackDeclared) {
    throw new Error(
      `Expected AttackDeclared event, received ${String(input.type)}`,
    );
  }
  return input.payload as IAttackDeclaredPayload;
}

function unwrapResolvedPayloads(
  input: readonly (IAttackResolvedPayload | IGameEvent)[] | undefined,
): readonly IAttackResolvedPayload[] | undefined {
  if (input === undefined) return undefined;
  return input.map((entry) => {
    if (!isGameEvent(entry)) return entry;
    if (entry.type !== GameEventType.AttackResolved) {
      throw new Error(
        `Expected AttackResolved event, received ${String(entry.type)}`,
      );
    }
    return entry.payload as IAttackResolvedPayload;
  });
}

function auditVolleyStages(options: {
  readonly calculation?: IToHitCalculation;
  readonly projection?: ICombatRangeHex;
  readonly declared?: IAttackDeclaredPayload;
  readonly calcBreakdown?: IParsedModifierBreakdown;
  readonly projBreakdown?: IParsedModifierBreakdown;
  readonly declaredBreakdown?: IParsedModifierBreakdown;
}): ICalculationStage[] {
  const {
    calculation,
    projection,
    declared,
    calcBreakdown,
    projBreakdown,
    declaredBreakdown,
  } = options;
  const stages: ICalculationStage[] = [];

  if (calculation && calcBreakdown) {
    stages.push(
      calculationStage({
        id: 'attack.calculation.base',
        unit: 'modifier',
        rule: 'Verify calculator baseToHit matches its base gunnery modifier',
        policy: 'integer',
        expected: calculation.baseToHit,
        actual: calcBreakdown.base,
      }),
      buildSumToFinalTnStage({
        id: 'attack.calculation.sum_to_final_tn',
        layerLabel: 'calculator',
        breakdown: calcBreakdown,
        finalToHit: calculation.finalToHit,
      }),
    );
  }

  if (projection && projBreakdown) {
    if (calculation && calcBreakdown) {
      stages.push(
        ...compareModifierBreakdowns({
          prefix: 'attack.projection',
          expected: calcBreakdown,
          actual: projBreakdown,
          expectedLabel: 'calculator',
          actualLabel: 'projection',
          missingActualReason: 'Projection has no toHitModifiers',
        }),
        calculationStage({
          id: 'attack.projection.final_tn',
          unit: 'TN',
          rule: 'Compare volley final target number from calculator to projection',
          policy: 'integer',
          expected: calculation.finalToHit,
          actual: projection.toHitNumber,
        }),
      );
    }

    stages.push(
      calculationStage({
        id: 'attack.projection.cover_modifier',
        unit: 'modifier',
        rule: 'Verify projection targetCoverModifier matches Partial Cover modifier in toHitModifiers',
        policy: 'integer',
        expected: modifierValueByKey(projBreakdown, 'partial_cover'),
        actual: projection.targetCoverModifier,
      }),
      calculationStage({
        id: 'attack.projection.hull_down_modifier',
        unit: 'modifier',
        rule: 'Verify projection targetHullDownModifier matches Hull-Down modifier in toHitModifiers',
        policy: 'integer',
        expected: modifierValueByKey(projBreakdown, 'hull_down'),
        actual: projection.targetHullDownModifier ?? 0,
      }),
      buildSumToFinalTnStage({
        id: 'attack.projection.sum_to_final_tn',
        layerLabel: 'projection',
        breakdown: projBreakdown,
        finalToHit: projection.toHitNumber,
      }),
    );
  }

  if (declared && declaredBreakdown) {
    const reference =
      projection && projBreakdown
        ? {
            label: 'projection',
            breakdown: projBreakdown,
            finalToHit: projection.toHitNumber,
          }
        : calculation && calcBreakdown
          ? {
              label: 'calculator',
              breakdown: calcBreakdown,
              finalToHit: calculation.finalToHit,
            }
          : undefined;

    if (reference) {
      stages.push(
        ...compareModifierBreakdowns({
          prefix: 'attack.declared',
          expected: reference.breakdown,
          actual: declaredBreakdown,
          expectedLabel: reference.label,
          actualLabel: 'AttackDeclared',
        }),
        calculationStage({
          id: 'attack.declared.final_tn',
          unit: 'TN',
          rule: `Compare volley final target number from ${reference.label} to AttackDeclared`,
          policy: 'integer',
          expected: reference.finalToHit,
          actual: declared.toHitNumber,
        }),
      );
    } else {
      stages.push(
        calculationStage({
          id: 'attack.declared.base',
          unit: 'modifier',
          rule: 'Verify AttackDeclared volley includes a valid base gunnery modifier',
          policy: 'integer',
          expected: declaredBreakdown.base,
          actual: declaredBreakdown.base,
          ...(declaredBreakdown.base === undefined
            ? { reason: 'Missing base gunnery modifier in AttackDeclared' }
            : {}),
        }),
      );
    }

    stages.push(
      buildSumToFinalTnStage({
        id: 'attack.declared.sum_to_final_tn',
        layerLabel: 'AttackDeclared volley',
        breakdown: declaredBreakdown,
        finalToHit: declared.toHitNumber,
      }),
    );
  }

  return stages;
}

/**
 * Audit a ranged attack calculation across whichever layers are supplied
 * (calculator, projection, declaration, resolution) at both volley and
 * per-weapon granularity.
 */
export function auditRangedAttackCalculation(
  input: IRangedAttackCalculationAuditInput,
): IRangedAttackCalculationAudit {
  const declared = unwrapDeclaredPayload(input.declared);
  const resolved = unwrapResolvedPayloads(input.resolved);
  const calcBreakdown = input.calculation
    ? parseModifierBreakdown(input.calculation.modifiers)
    : undefined;
  const projBreakdown = input.projection
    ? parseModifierBreakdown(input.projection.toHitModifiers)
    : undefined;
  const declaredBreakdown = declared
    ? parseModifierBreakdown(declared.modifiers)
    : undefined;

  const volleyStages = auditVolleyStages({
    calculation: input.calculation,
    projection: input.projection,
    declared,
    calcBreakdown,
    projBreakdown,
    declaredBreakdown,
  });

  const weaponIds = collectOrderedWeaponIds({
    declared,
    projection: input.projection,
    weaponCalculations: input.weaponCalculations,
    resolved,
  });
  const stagePrefixes = buildWeaponStagePrefixes(weaponIds);
  const projByWeaponId = new Map(
    (input.projection?.weaponRangeOptions ?? []).map((option) => [
      option.weaponId,
      option,
    ]),
  );
  const declByWeaponId = new Map(
    (declared?.weaponAttacks ?? []).map((entry) => [entry.weaponId, entry]),
  );
  const resByWeaponId = new Map(
    (resolved ?? []).map((entry) => [entry.weaponId, entry]),
  );

  const weapons: IRangedAttackWeaponAudit[] = [];
  for (const weaponId of weaponIds) {
    const weaponAudit = auditSingleWeapon({
      weaponId,
      stagePrefix: stagePrefixes.get(weaponId)!,
      weaponCalc: input.weaponCalculations?.[weaponId],
      projection: input.projection,
      projOption: projByWeaponId.get(weaponId),
      declared,
      declaredVolleyBreakdown: declaredBreakdown,
      weaponAttack: declByWeaponId.get(weaponId),
      resolved,
      resolvedWeapon: resByWeaponId.get(weaponId),
    });
    if (weaponAudit) weapons.push(weaponAudit);
  }

  const stages: ICalculationStage[] = [
    ...volleyStages,
    ...weapons.flatMap((weapon) => weapon.stages),
  ];
  const summary = summarizeCalculations(stages);
  const enrichment = declared
    ? summarizeEnrichment({ declared, weaponAudits: weapons })
    : undefined;

  return {
    stages,
    volleyStages,
    weapons,
    summary,
    ...(enrichment !== undefined ? { enrichment } : {}),
  };
}

/**
 * Extract the raw `AttackDeclared` event and its matching downstream
 * `AttackResolved` events from a session event log without mutating or
 * normalizing any payload fields.
 */
export function extractRangedAttackEvents(
  input: IRangedAttackEventsExtractInput,
): IExtractedRangedAttackEvents {
  const startIndex = Math.max(0, input.fromIndex ?? 0);
  let declaredIndex = -1;
  let declaredEvent: IGameEvent | undefined;
  let declared: IAttackDeclaredPayload | undefined;

  for (let i = startIndex; i < input.events.length; i += 1) {
    const event = input.events[i];
    if (event.type !== GameEventType.AttackDeclared) continue;
    if (input.turn !== undefined && event.turn !== input.turn) continue;
    const payload = event.payload as IAttackDeclaredPayload;
    if (
      input.attackerId !== undefined &&
      payload.attackerId !== input.attackerId
    ) {
      continue;
    }
    if (input.targetId !== undefined && payload.targetId !== input.targetId) {
      continue;
    }
    declaredIndex = i;
    declaredEvent = event;
    declared = payload;
    break;
  }

  if (!declaredEvent || !declared) {
    return { resolvedEvents: [], resolved: [] };
  }

  const declaredWeaponIds = new Set(declared.weapons);
  const resolvedEvents: IGameEvent[] = [];
  const resolved: IAttackResolvedPayload[] = [];
  for (let i = declaredIndex + 1; i < input.events.length; i += 1) {
    const event = input.events[i];
    if (event.turn !== declaredEvent.turn) break;
    if (event.type === GameEventType.AttackDeclared) {
      const nextDeclared = event.payload as IAttackDeclaredPayload;
      if (
        nextDeclared.attackerId === declared.attackerId &&
        nextDeclared.targetId === declared.targetId
      ) {
        break;
      }
      continue;
    }
    if (event.type !== GameEventType.AttackResolved) continue;
    const payload = event.payload as IAttackResolvedPayload;
    if (
      payload.attackerId !== declared.attackerId ||
      payload.targetId !== declared.targetId
    ) {
      continue;
    }
    if (!declaredWeaponIds.has(payload.weaponId)) continue;
    resolvedEvents.push(event);
    resolved.push(payload);
  }

  return { declaredEvent, declared, resolvedEvents, resolved };
}

/**
 * Audit an actual ranged attack directly from raw session events (including
 * compact complete-game AI events) against optional calculator and projection
 * observations.
 */
export function auditRangedAttackEvents(
  input: IRangedAttackEventsAuditInput,
): IRangedAttackCalculationAudit {
  const extracted = extractRangedAttackEvents(input);
  if (!extracted.declaredEvent || !extracted.declared) {
    const baseStages =
      input.calculation || input.projection || input.weaponCalculations
        ? auditRangedAttackCalculation({
            calculation: input.calculation,
            weaponCalculations: input.weaponCalculations,
            projection: input.projection,
          })
        : undefined;
    const missingDeclaredStage = calculationStage({
      id: 'attack.declared.final_tn',
      unit: 'TN',
      rule: 'Locate authoritative AttackDeclared event in session log',
      policy: 'integer',
      expected: input.projection?.toHitNumber ?? input.calculation?.finalToHit,
      actual: undefined,
      reason: 'No matching AttackDeclared event found',
    });
    const volleyStages = [
      ...(baseStages?.volleyStages ?? []),
      missingDeclaredStage,
    ];
    const weapons = baseStages?.weapons ?? [];
    const stages = [
      ...volleyStages,
      ...weapons.flatMap((weapon) => weapon.stages),
    ];
    return {
      stages,
      volleyStages,
      weapons,
      summary: summarizeCalculations(stages),
    };
  }

  const includeResolved =
    extracted.resolvedEvents.length > 0 || input.requireResolution === true;
  return auditRangedAttackCalculation({
    calculation: input.calculation,
    weaponCalculations: input.weaponCalculations,
    projection: input.projection,
    declared: extracted.declaredEvent,
    ...(includeResolved ? { resolved: extracted.resolvedEvents } : {}),
  });
}
