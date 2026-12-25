import type { IBattleMission } from '@/types/scenario/BattleMission';

/** How many units a way out takes; 0 for a mission without one. */
export function exitsNeeded(exit: IBattleMission['exit']): number {
  return exit ? Math.ceil((exit.unitIds.length * exit.percent) / 100) : 0;
}
