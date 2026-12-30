/**
 * Presentation strings for a Movement Budget's consequences: defensive
 * evasion, heat, own-attack cost and any piloting roll the route forecasts.
 * Every number is read from `IBudgetOption` as supplied by the movement
 * selectors; this module only formats and computes no rule values.
 */

import { MovementType, type IBudgetOption } from '@/types/gameplay';

import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';
import { boosterCheckName } from '../pilotingReadout';

export type IBudgetCheckForecast = NonNullable<IBudgetOption['checks']>[number];

export function signed(value: number): string {
  return value < 0 ? `${value}` : `+${value}`;
}

/** Compact visible line: `Heat +2 · Defense +2 · Your fire +2`. */
export function formatConsequenceLine(
  budget: IBudgetOption,
  fireLabel: 'Your fire' | 'Fire' = 'Your fire',
  defenseLabel: 'Defense' | 'Def' = 'Defense',
): string {
  const parts = [`Heat ${signed(budget.heatGenerated)}`];
  if (budget.evasion !== undefined) {
    parts.push(`${defenseLabel} ${signed(budget.evasion)}`);
  }
  parts.push(
    budget.mode === MovementType.Sprint
      ? 'No attacks'
      : `${fireLabel} ${signed(budget.attackerToHitModifier)}`,
  );
  return parts.join(' · ');
}

/** Full-sentence description of the defense and attack figures. */
export function describeConsequences(budget: IBudgetOption): string {
  const sentences: string[] = [];
  if (budget.evasion !== undefined) {
    sentences.push(`Enemies need ${signed(budget.evasion)} to hit this unit.`);
  }
  sentences.push(
    budget.mode === MovementType.Sprint
      ? 'This unit cannot attack or spot this round.'
      : `This unit’s attacks take ${signed(budget.attackerToHitModifier)}.`,
  );
  return sentences.join(' ');
}

/**
 * One warning line per forecast check, e.g.
 * `Run: piloting roll at hex 3,-1 (TN 7) — Running on pavement`. Shows the
 * target number when known, else a non-zero extra modifier.
 */
export function formatCheckWarning(
  budget: IBudgetOption,
  check: IBudgetCheckForecast,
): string {
  const odds =
    check.targetNumber !== undefined
      ? ` (TN ${check.targetNumber})`
      : check.additionalModifier !== 0
        ? ` (${signed(check.additionalModifier)})`
        : '';
  const booster = boosterCheckName(check.reasonCode);
  if (booster)
    return `${MOVEMENT_TYPE_LABEL[budget.mode]}: ${booster} before moving${odds}`;
  return `${MOVEMENT_TYPE_LABEL[budget.mode]}: piloting roll at hex ${check.hex.q},${check.hex.r}${odds} — ${check.reason}`;
}
