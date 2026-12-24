import type {
  IHexGrid,
  IPendingPSR,
  IPhysicalDisplacement,
} from '@/types/gameplay';

import { planDisplacementTerrainPSRs } from './terrainPsrTriggers';

/**
 * The terrain rolls one displaced unit owes, in the player's and the
 * simulator's battle alike. Every displacement goes through MegaMek 48fcb2f64
 * `doEntityDisplacement` (TWGameManager.java:9694-9866), except an attacker
 * that misses a DFA: it falls instead.
 */
export function planShovedTerrainPSRs(options: {
  readonly grid: IHexGrid;
  readonly unit: Parameters<typeof planDisplacementTerrainPSRs>[0]['unit'];
  readonly displacement: IPhysicalDisplacement;
  readonly attackerId: string;
  readonly optionalRules?: readonly string[];
}): readonly IPendingPSR[] {
  const { attackerId, displacement, grid, unit } = options;
  const { from, reason, to, unitId } = displacement;
  if (from.q === to.q && from.r === to.r) return [];
  if (unitId === attackerId && reason === 'dfa_miss') return [];
  return planDisplacementTerrainPSRs({
    grid,
    unitId,
    unit,
    from,
    to,
    optionalRules: options.optionalRules,
  });
}
