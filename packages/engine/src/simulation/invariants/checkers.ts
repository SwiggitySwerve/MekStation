/**
 * Invariant Checker Functions
 * Pure functions that check game state invariants.
 */

import { type IGameState } from '@/types/gameplay';

import type { IViolation } from './types';

function coordKey(q: number, r: number): string {
  return `${q},${r}`;
}

export function checkUnitPositionUniqueness(
  state: IGameState,
): readonly IViolation[] {
  const violations: IViolation[] = [];
  const positionMap = new Map<string, string[]>();

  for (const unit of Object.values(state.units)) {
    if (unit.destroyed || unit.hasRetreated) continue;

    const key = coordKey(unit.position.q, unit.position.r);
    const existing = positionMap.get(key) || [];
    existing.push(unit.id);
    positionMap.set(key, existing);
  }

  for (const [key, unitIds] of Array.from(positionMap.entries())) {
    if (unitIds.length > 1) {
      const [q, r] = key.split(',').map(Number);
      violations.push({
        invariant: 'unit_position_uniqueness',
        severity: 'critical',
        message: `Multiple units occupy the same hex: ${unitIds.join(', ')}`,
        context: {
          position: { q, r },
          unitIds,
        },
      });
    }
  }

  return violations;
}

export function checkHeatNonNegative(state: IGameState): readonly IViolation[] {
  const violations: IViolation[] = [];

  for (const unit of Object.values(state.units)) {
    if (unit.heat < 0) {
      violations.push({
        invariant: 'heat_non_negative',
        severity: 'critical',
        message: `Unit ${unit.id} has negative heat: ${unit.heat}`,
        context: {
          unitId: unit.id,
          heat: unit.heat,
        },
      });
    }
  }

  return violations;
}

export function checkArmorBounds(state: IGameState): readonly IViolation[] {
  const violations: IViolation[] = [];

  for (const unit of Object.values(state.units)) {
    for (const [location, value] of Object.entries(unit.armor)) {
      if (value < 0) {
        violations.push({
          invariant: 'armor_bounds',
          severity: 'critical',
          message: `Unit ${unit.id} has negative armor at ${location}: ${value}`,
          context: {
            unitId: unit.id,
            location,
            value,
            type: 'armor',
          },
        });
      }
    }

    for (const [location, value] of Object.entries(unit.structure)) {
      if (value < 0) {
        violations.push({
          invariant: 'armor_bounds',
          severity: 'critical',
          message: `Unit ${unit.id} has negative structure at ${location}: ${value}`,
          context: {
            unitId: unit.id,
            location,
            value,
            type: 'structure',
          },
        });
      }
    }
  }

  return violations;
}
