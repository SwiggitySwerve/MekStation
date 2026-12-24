import {
  GameEventType,
  type GameSide,
  type IGameEvent,
  type IGameUnit,
  type IHex,
  type IHexGrid,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

export const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);

export function makeGrid(
  terrain: Readonly<Record<string, string>> = {},
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -6; q <= 6; q++) {
    for (let r = -6; r <= 6; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: terrain[key] ?? TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { config: { radius: 6 }, hexes };
}

export function makeUnit(
  id: string,
  side: GameSide,
  overrides: Partial<IGameUnit> = {},
): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

export function psrTuples(events: readonly IGameEvent[]) {
  return events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map((event) => {
      const payload = event.payload as IPSRTriggeredPayload;
      return [
        payload.reasonCode,
        payload.additionalModifier,
        payload.triggerSource,
      ];
    });
}
