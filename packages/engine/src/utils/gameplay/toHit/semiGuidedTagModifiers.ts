import type { IToHitModifierDetail } from '@/types/gameplay';

import { rangedTargetNumber } from './aggregation';

export interface ISemiGuidedTagToHitContext {
  readonly isSemiGuided?: boolean;
  readonly targetTagDesignated?: boolean;
  readonly isIndirectFire?: boolean;
  readonly indirectFirePenalty?: number;
  /** A mortar that nobody spots for (`indirectFire.ts`). */
  readonly isBlindLob?: boolean;
  /** The shot's penalty holds +1 for a spotter that attacks. */
  readonly spotterAttacked?: boolean;
}

function isSemiGuidedTagActive(
  context: ISemiGuidedTagToHitContext | undefined,
): boolean {
  return context?.isSemiGuided === true && context.targetTagDesignated === true;
}

export function calculateSemiGuidedTagTargetMovementModifier(
  context: ISemiGuidedTagToHitContext | undefined,
  targetMovementModifier: IToHitModifierDetail,
): IToHitModifierDetail | null {
  if (!isSemiGuidedTagActive(context)) return null;
  if (targetMovementModifier.value <= 0) return null;

  return {
    name: 'Semi-guided TAG target movement',
    value: -targetMovementModifier.value,
    source: 'equipment',
    description: `Semi-guided TAG cancels target movement: -${targetMovementModifier.value}`,
  };
}

export function calculateSemiGuidedTagIndirectFireModifier(
  context: ISemiGuidedTagToHitContext | undefined,
): IToHitModifierDetail | null {
  if (!isSemiGuidedTagActive(context)) return null;
  if (context?.isIndirectFire !== true) return null;
  const indirectPenalty = Math.max(0, context.indirectFirePenalty ?? 0);
  if (indirectPenalty <= 0) return null;
  const relief = Math.min(1, indirectPenalty);

  return {
    name: 'Semi-guided TAG indirect fire',
    value: -relief,
    source: 'equipment',
    description: `Semi-guided TAG indirect-fire relief: -${relief}`,
  };
}

/** Every spelling an indirect shot's terrain lines are declared under. */
const TERRAIN_LINES =
  /^(target terrain|intervening terrain|enhanced imaging)$/i;

/**
 * A shot's to-hit lines once its target carries a TAG mark: the one owner for
 * the preview, the declaration, the roll and the simulator. Total Warfare
 * (MegaMek 48fcb2f64a1b, TWRulesAmmo.java:134-152): a direct shot loses the
 * target movement modifier, sprinting included (ComputeTargetToHitMods.java:
 * 253-264). An indirect one also ignores the target's terrain
 * (ComputeTerrainMods.java:164-191) and the intervening terrain
 * (ComputeToHit.java:472-474), and takes -1 for the indirect +1 in place of
 * every spotter modifier (ComputeToHit.java:1662-1689).
 * Terrain does not hinder a mortar without a spotter, marked target or not
 * (ComputeTerrainMods.java:176-191).
 */
export function applySemiGuidedTag<
  T extends Pick<IToHitModifierDetail, 'name' | 'value'>,
>(
  context: ISemiGuidedTagToHitContext | undefined,
  declared: readonly T[],
): readonly (T | IToHitModifierDetail)[] {
  const modifiers = context?.isBlindLob
    ? declared.filter(({ name }) => !TERRAIN_LINES.test(name))
    : declared;
  if (!isSemiGuidedTagActive(context)) {
    // Any other shot only stops paying for a spotter that attacks
    // (ComputeToHit.java:1694-1699).
    return context?.targetTagDesignated && context.spotterAttacked
      ? [
          ...modifiers,
          { name: 'TAG: spotter attack', value: -1, source: 'equipment' },
        ]
      : modifiers;
  }
  const indirect = context?.isIndirectFire === true;
  const movement = modifiers
    .filter(
      ({ name }) =>
        name === 'Target Movement (TMM)' || name === 'Target Sprinted',
    )
    .reduce((sum, { value }) => sum + value, 0);
  const relief = calculateSemiGuidedTagTargetMovementModifier(context, {
    name: 'Target Movement (TMM)',
    value: movement,
    source: 'target_movement',
  });
  const kept = modifiers.filter(
    ({ name }) =>
      name !== 'Semi-guided TAG target movement' &&
      !(
        indirect &&
        (name === 'Indirect fire' ||
          name === 'Semi-guided TAG indirect fire' ||
          TERRAIN_LINES.test(name))
      ),
  );
  // A shot declared against the mark already carries no indirect line.
  const penalised = modifiers.some(({ name }) => name === 'Indirect fire');
  const arc: IToHitModifierDetail[] =
    indirect && penalised
      ? [
          { name: 'Indirect fire', value: 1, source: 'other' },
          calculateSemiGuidedTagIndirectFireModifier({
            ...context,
            indirectFirePenalty: 1,
          })!,
        ]
      : [];
  return [...kept, ...(relief ? [relief] : []), ...arc];
}

/**
 * The preview of a semi-guided shot at a target without a mark: TAG rolls in
 * the same phase, so the number after a hit is shown beside the one without.
 * The line adds nothing to the shot.
 */
export function semiGuidedTagPreviewNote(
  context: ISemiGuidedTagToHitContext | undefined,
  modifiers: readonly Pick<IToHitModifierDetail, 'name' | 'value'>[],
): IToHitModifierDetail | null {
  if (!context || context.targetTagDesignated) return null;
  if (!context.isSemiGuided && !context.spotterAttacked) return null;
  const marked = applySemiGuidedTag(
    { ...context, targetTagDesignated: true },
    modifiers,
  );
  const number = rangedTargetNumber(marked);
  if (number === rangedTargetNumber(modifiers)) return null;
  const changed = [
    ...marked
      .filter(({ name }) => /^(Semi-guided )?TAG\b/.test(name))
      .map(({ name, value }) => `${name} ${value}`),
    ...modifiers
      .filter(
        ({ name }) =>
          context.isSemiGuided &&
          context.isIndirectFire &&
          TERRAIN_LINES.test(name),
      )
      .map(({ name }) => `${name} ignored`),
  ];
  return {
    name: `If TAG Hits: To-Hit ${number}`,
    value: 0,
    source: 'equipment',
    description: `If a TAG hits this target first: ${changed.join(', ')}`,
  };
}

/**
 * The number to roll when the mark came after the declaration: TAG fires first
 * in the same phase. A shot declared against a marked target is unchanged.
 */
export function semiGuidedTagResolutionToHit(
  declared: number,
  modifiers: readonly Pick<IToHitModifierDetail, 'name' | 'value'>[],
  context: ISemiGuidedTagToHitContext,
): number {
  const marked = applySemiGuidedTag(context, modifiers);
  return rangedTargetNumber(marked) === rangedTargetNumber(modifiers)
    ? declared
    : rangedTargetNumber(marked);
}
