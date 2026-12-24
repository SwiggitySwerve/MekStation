import type {
  IGameState,
  IHexGrid,
  IPhysicalDisplacement,
} from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

export { elevationDifferenceBetween } from '@/utils/gameplay/physicalAttacks/elevation';

export function displaceUnit(
  state: IGameState,
  unitId: string,
  to: IPhysicalDisplacement['to'],
): IGameState {
  const unit = state.units[unitId];
  if (!unit) return state;

  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unit,
        position: to,
      },
    },
  };
}

export function applyPhysicalDisplacementsToGrid(
  grid: IHexGrid | undefined,
  displacements: readonly IPhysicalDisplacement[],
): IHexGrid | undefined {
  if (!grid || displacements.length === 0) return grid;

  let nextGrid = grid;
  for (const displacement of displacements) {
    const fromKey = coordToKey(displacement.from);
    const toKey = coordToKey(displacement.to);
    const hexes = new Map(nextGrid.hexes);
    const fromHex = hexes.get(fromKey);
    const toHex = hexes.get(toKey);

    if (fromHex?.occupantId === displacement.unitId) {
      hexes.set(fromKey, { ...fromHex, occupantId: null });
    }
    if (toHex) {
      hexes.set(toKey, { ...toHex, occupantId: displacement.unitId });
    }

    nextGrid = { ...nextGrid, hexes };
  }

  return nextGrid;
}
