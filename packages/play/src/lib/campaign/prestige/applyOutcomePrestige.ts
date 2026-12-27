/**
 * Applies a battle outcome's prestige effects. Only arrived roster units count.
 * The post-battle processor skips outcomes it has already applied (by
 * `matchId`); a repeat here adds history again.
 *
 * @module lib/campaign/prestige/applyOutcomePrestige
 */

import type { BattleUnitManifest } from '@/types/campaign/BattleUnitManifest';
import type { IUnitPrestige } from '@/types/campaign/Prestige';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { battleResultForSide } from '@/types/gameplay/BattleResult';

import { resolveDeltaRosterUnit } from '../battleUnitManifest';
import {
  adjustPrestige,
  createDefaultUnitPrestige,
  deriveUnitPrestigeSignal,
} from './prestigeScorer';

/**
 * Apply a battle outcome's prestige effects to a campaign's prestige list.
 *
 * @param outcome - the combat outcome being applied
 * @param current - the campaign's current `unitPrestige` list (may be empty)
 * @param appliedAt - ISO-8601 timestamp the outcome is applied
 * @param manifest - the battle's launch manifest; prestige is keyed by the
 *   roster unit it names, and units with no roster unit get none (T1)
 * @returns the updated `unitPrestige` list
 */
export function applyOutcomePrestige(
  outcome: ICombatOutcome,
  current: readonly IUnitPrestige[],
  appliedAt: string,
  manifest: BattleUnitManifest | undefined,
): readonly IUnitPrestige[] {
  if (outcome.unitDeltas.length === 0) {
    return current;
  }

  // Index existing records by unit id for O(1) lookup.
  const byUnit = new Map<string, IUnitPrestige>();
  for (const record of current) {
    byUnit.set(record.unitId, record);
  }

  const winner = outcome.report.winner;

  for (const delta of outcome.unitDeltas) {
    if (delta.neverArrived) continue;
    const resolution = resolveDeltaRosterUnit(delta, manifest);
    if (resolution.kind !== 'roster') continue;
    const unitId = resolution.rosterUnitId;
    const won = battleResultForSide(winner, delta.side) === 'victory';
    const signal = deriveUnitPrestigeSignal(
      delta,
      won,
      outcome.matchId,
      appliedAt,
    );
    const existing = byUnit.get(unitId) ?? createDefaultUnitPrestige(unitId);
    byUnit.set(unitId, adjustPrestige(existing, signal));
  }

  return Array.from(byUnit.values());
}
