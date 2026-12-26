import {
  GameEventType,
  isGameEvent,
  type IGameCreatedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import { deriveState } from '@/utils/gameplay/gameState';

/** Replay the host record in Node. The opening supplies the sheet's locations,
 * while the fold accounts for indirect losses and shared torso structure. */
export function recordedSheetCells(
  rows: readonly unknown[],
): Record<string, string[]> {
  if (!rows.every(isGameEvent) || rows[0]?.type !== GameEventType.GameCreated)
    throw new Error('Expected the recorded battle from its opening');
  const { units } = rows[0].payload as IGameCreatedPayload;
  if (new Set(units.map(({ id }) => id)).size !== units.length)
    throw new Error('Duplicate unit in the recorded opening');
  const final = deriveState(rows[0].gameId, rows);
  return Object.fromEntries(
    units.map((unit) => {
      const cells: string[] = [];
      for (const [kind, initial] of [
        ['armor', unit.armorByLocation],
        ['structure', unit.structureByLocation],
      ] as const) {
        if (!initial || !Object.keys(initial).length)
          throw new Error('Missing ' + kind + ' for ' + unit.id);
        for (const location of Object.keys(initial)) {
          const left = final.units[unit.id][kind][location];
          cells.push('location-' + kind + '-' + location + '=' + left);
        }
      }
      return [unit.id, cells.sort()];
    }),
  );
}
