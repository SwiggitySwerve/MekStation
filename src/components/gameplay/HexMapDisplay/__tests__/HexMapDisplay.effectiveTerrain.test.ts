/** @spec openspec/specs/tactical-map-interface/spec.md */
import type { IHexTerrain } from '@/types/gameplay';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import { coordToKey } from '@/utils/gameplay/hexMath';
import { buildTacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import { buildEffectiveHexTerrainFromProjectionFrame } from '../HexMapDisplay.stateDefaults';

const origin: IHexTerrain = {
  coordinate: { q: 0, r: 0 },
  elevation: 0,
  features: [],
};
const hill: IHexTerrain = {
  coordinate: { q: 1, r: 0 },
  elevation: 2,
  features: [],
};

function frameFor(terrain: IHexTerrain): ITacticalMapProjectionFrame {
  const hex = terrain.coordinate;
  return {
    source: 'shared-engine-projection',
    lookup: new Map([
      [
        coordToKey(hex),
        buildTacticalMapHexProjection({
          hex,
          terrain,
          inLegacyAttackRange: false,
        }),
      ],
    ]),
  };
}

describe('effective terrain for a tactical frame', () => {
  it('keeps the same board for fresh overlays on the same ground', () => {
    const board = [origin, hill];
    expect(
      buildEffectiveHexTerrainFromProjectionFrame(board, frameFor(hill)),
    ).toBe(board);
  });

  it('applies new ground and replacements without losing unprojected hexes', () => {
    const lowered = { ...hill, elevation: -1 };
    const board = [origin, hill];
    expect(
      buildEffectiveHexTerrainFromProjectionFrame(board, frameFor(lowered)),
    ).toEqual([origin, lowered]);
    expect(
      buildEffectiveHexTerrainFromProjectionFrame([origin], frameFor(hill)),
    ).toEqual(board);
    expect(board[1].elevation).toBe(2);
  });

  it('still collapses duplicate coordinates to the last supplied tile', () => {
    const board = [origin, { ...hill, elevation: 0 }, hill];
    expect(
      buildEffectiveHexTerrainFromProjectionFrame(board, frameFor(hill)),
    ).toEqual([origin, hill]);
  });
});
