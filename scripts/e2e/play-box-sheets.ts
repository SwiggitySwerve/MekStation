import { TARGET_BAND_LABEL } from '@/components/gameplay/TacticalUnitInspector/TacticalUnitInspectorTargetViews';
import { damageBandForUnit } from '@/hooks/gameplay/useUnitInspectorProjection';
import {
  GameEventType,
  GameSide,
  isGameEvent,
  type IGameCreatedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import { deriveState } from '@/utils/gameplay/gameState';

interface IRecordedSheet {
  readonly side: GameSide;
  readonly band: string;
  readonly cells: string[];
}

/** Replay the host record in Node. The opening supplies the sheet's locations,
 * while the fold accounts for indirect losses and shared torso structure. */
export function recordedRoster(
  rows: readonly unknown[],
): Record<string, IRecordedSheet> {
  if (!rows.every(isGameEvent) || rows[0]?.type !== GameEventType.GameCreated)
    throw new Error('Expected the recorded battle from its opening');
  const { units } = rows[0].payload as IGameCreatedPayload;
  if (new Set(units.map(({ id }) => id)).size !== units.length)
    throw new Error('Duplicate unit in the recorded opening');
  const final = deriveState(rows[0].gameId, rows);
  return Object.fromEntries(
    units.map((unit) => {
      const cells: string[] = [];
      const unitState = final.units[unit.id];
      if (unit.side !== GameSide.Player && unit.side !== GameSide.Opponent)
        throw new Error('Unexpected side for ' + unit.id);
      const damage = damageBandForUnit({
        unitId: unit.id,
        unitState,
        supplemental: { maxArmor: { [unit.id]: unit.armorByLocation ?? {} } },
      });
      for (const [kind, initial] of [
        ['armor', unit.armorByLocation],
        ['structure', unit.structureByLocation],
      ] as const) {
        if (!initial || !Object.keys(initial).length)
          throw new Error('Missing ' + kind + ' for ' + unit.id);
        for (const [location, max] of Object.entries(initial)) {
          const left = unitState[kind][location];
          const points = left === max ? String(left) : left + '/' + max;
          cells.push('location-' + kind + '-' + location + '=' + points);
        }
      }
      return [
        unit.id,
        {
          side: unit.side,
          band: TARGET_BAND_LABEL[damage],
          cells: cells.sort(),
        },
      ];
    }),
  );
}
