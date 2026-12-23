/**
 * How far a unit falls when a step or a shove fails. MegaMek 48fcb2f64
 * TWGameManager.java:9554-9592 and 9737-9750.
 */
import {
  type IHexCoordinate,
  type IHexGrid,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { displacementFallDrop, fallDropBetween } from '../fallDrop';
import { planMovementTerrainEffects } from '../terrainPsrTriggers';

const FROM: IHexCoordinate = { q: 0, r: 0 };
const TO: IHexCoordinate = { q: 0, r: -1 };

interface IGround {
  readonly elevation?: number;
  readonly water?: number;
  readonly ice?: boolean;
  readonly rubble?: boolean;
}

function board(from: IGround, to: IGround): IHexGrid {
  const grid = createHexGrid({ radius: 2 });
  for (const [key, ground] of [
    ['0,0', from],
    ['0,-1', to],
  ] as const) {
    const hex = grid.hexes.get(key);
    if (!hex) throw new Error(`No hex ${key}`);
    const features = [
      ...(ground.water
        ? [{ type: TerrainType.Water, level: ground.water }]
        : []),
      ...(ground.ice ? [{ type: TerrainType.Ice, level: 1 }] : []),
      ...(ground.rubble ? [{ type: TerrainType.Rubble, level: 1 }] : []),
    ];
    grid.hexes.set(key, {
      ...hex,
      elevation: ground.elevation ?? 0,
      terrain: features.length > 0 ? JSON.stringify(features) : hex.terrain,
    });
  }
  return grid;
}

describe('the drop between two hexes', () => {
  it.each<[string, IGround, IGround, ReturnType<typeof fallDropBetween>]>([
    ['level ground', {}, {}, undefined],
    ['a step down', { elevation: 2 }, {}, { height: 2, waterDepth: 0 }],
    [
      'a step up falls back',
      {},
      { elevation: 1 },
      { height: 1, waterDepth: 0 },
    ],
    ['wading in', {}, { water: 1 }, { height: 1, waterDepth: 1 }],
    [
      'a bank above deep water',
      { elevation: 1 },
      { water: 2 },
      { height: 3, waterDepth: 2 },
    ],
    ['wading on', { water: 1 }, { water: 1 }, { height: 0, waterDepth: 1 }],
    ['ice over water', {}, { water: 2, ice: true }, undefined],
  ])('%s', (_label, from, to, drop) => {
    expect(fallDropBetween(board(from, to), FROM, TO)).toEqual(drop);
  });

  it('keeps a shoved unit on its feet for one level only', () => {
    const drop = (elevation: number) =>
      displacementFallDrop(board({ elevation }, {}), FROM, TO);
    expect(drop(1)).toBeUndefined();
    expect(drop(2)).toEqual({ height: 2, waterDepth: 0 });
  });
});

describe('a check owed for a step', () => {
  const checks = (to: IGround, movementType: MovementType) =>
    planMovementTerrainEffects({
      grid: board({ elevation: 1 }, to),
      unitId: 'p',
      unit: { unitType: 'BattleMech' },
      movementType,
      steps: [
        {
          kind: movementType === MovementType.Jump ? 'jump' : 'forward',
          index: 0,
          from: FROM,
          to: TO,
        },
      ],
    }).map((effect) => effect.kind === 'psr' && effect.psr.fallDrop);

  it('remembers the drop when the unit walks', () => {
    expect(checks({ water: 1 }, MovementType.Walk)).toEqual([
      { height: 2, waterDepth: 1 },
    ]);
    expect(checks({ rubble: true }, MovementType.Walk)).toEqual([
      { height: 1, waterDepth: 0 },
    ]);
  });

  it('falls where it lands after a jump', () => {
    expect(checks({ water: 1 }, MovementType.Jump)).toEqual([undefined]);
  });
});
