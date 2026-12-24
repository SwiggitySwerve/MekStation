/**
 * Label solo salvage with the opponent's design after allocation. The session
 * unit name is the pilot's label, so only the launch-verified canonical design
 * reference names a unit. Values, shares and order are never recomputed.
 */
import type {
  ISalvageAllocation,
  ISalvageCandidate,
  ISalvageReport,
} from '@/types/campaign/Salvage';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { WIZARD_REPRESENTATIVE_UNITS } from '../wizard/representativeUnits';

/** Session unit id → design name, only where one canonical design matches. */
export function soloOpponentDesignations(
  units: readonly IGameUnit[],
  deltas: readonly IUnitCombatDelta[],
): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const unit of units) {
    if (unit.side !== GameSide.Opponent || unit.customUnitDefinition) continue;
    const [delta, ...otherDeltas] = deltas.filter((d) => d.unitId === unit.id);
    if (
      !delta ||
      otherDeltas.length > 0 ||
      delta.side !== GameSide.Opponent ||
      delta.unitRef !== unit.unitRef ||
      delta.unitSource !== undefined
    )
      continue;
    const [design, ...otherDesigns] = WIZARD_REPRESENTATIVE_UNITS.filter(
      (candidate) => candidate.unitRef === unit.unitRef,
    );
    if (design && otherDesigns.length === 0)
      names.set(unit.id, design.unitName);
  }
  return names;
}

function label(
  candidates: readonly ISalvageCandidate[],
  names: ReadonlyMap<string, string>,
): ISalvageCandidate[] {
  return candidates.map((candidate) => {
    const name = candidate.source === 'unit' && names.get(candidate.unitId);
    return name ? { ...candidate, designation: name } : candidate;
  });
}

export function labelSoloSalvage(
  allocation: ISalvageAllocation,
  report: ISalvageReport,
  names: ReadonlyMap<string, string>,
): { allocation: ISalvageAllocation; report: ISalvageReport } {
  return {
    allocation: {
      ...allocation,
      pool: {
        ...allocation.pool,
        candidates: label(allocation.pool.candidates, names),
      },
      mercenaryAward: {
        ...allocation.mercenaryAward,
        candidates: label(allocation.mercenaryAward.candidates, names),
      },
      employerAward: {
        ...allocation.employerAward,
        candidates: label(allocation.employerAward.candidates, names),
      },
    },
    report: { ...report, candidates: label(report.candidates, names) },
  };
}
