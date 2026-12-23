/**
 * Player-facing disclosure of a combat hex's target ids.
 *
 * A fogged contact's unit id can embed its design (a skirmish id such as
 * `opponent-0-atlas-as7-d`), so text the viewer reads names only ids that
 * are positively listed in `visibleTargetUnitIds`. Every other target id,
 * whether obscured or in neither subset (a mixed hex where another contact
 * is selected), is counted as an unknown contact. Technical `data-*`
 * attributes keep the raw ids; this owner covers visible and aria text only.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { ICombatRangeHex } from '@/types/gameplay';

type CombatTargetIds = Pick<
  ICombatRangeHex,
  'targetUnitIds' | 'visibleTargetUnitIds'
>;

export interface ICombatTargetDisclosure {
  /** Target ids the viewer is allowed to read, in target order. */
  readonly disclosedUnitIds: readonly string[];
  /** Targets withheld from the viewer. */
  readonly unknownContactCount: number;
}

export function discloseCombatTargets(
  combat: CombatTargetIds,
): ICombatTargetDisclosure {
  const visible = new Set(combat.visibleTargetUnitIds ?? []);
  const disclosedUnitIds: string[] = [];
  let unknownContactCount = 0;
  for (const unitId of combat.targetUnitIds ?? []) {
    if (visible.has(unitId)) {
      disclosedUnitIds.push(unitId);
    } else {
      unknownContactCount += 1;
    }
  }
  return { disclosedUnitIds, unknownContactCount };
}

/** `''`, `'unknown contact'` or `'N unknown contacts'`. */
export function formatUnknownContactCount(count: number): string {
  if (count <= 0) return '';
  return count === 1 ? 'unknown contact' : `${count} unknown contacts`;
}

/**
 * Disclosed ids followed by the unknown-contact count, joined by
 * `separator`; null when the hex has no target.
 */
export function formatDisclosedCombatTargets(
  combat: CombatTargetIds,
  separator = ', ',
): string | null {
  const { disclosedUnitIds, unknownContactCount } =
    discloseCombatTargets(combat);
  const parts = [
    ...disclosedUnitIds,
    formatUnknownContactCount(unknownContactCount),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(separator) : null;
}
