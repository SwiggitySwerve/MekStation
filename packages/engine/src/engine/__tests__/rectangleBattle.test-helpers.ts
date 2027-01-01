/** Battles between catalog units on a board of any shape, both sides played by the computer. */
import type { IGameUnit, IHexGrid } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import type { InteractiveSession } from '../InteractiveSession';
import type { IAdaptedUnit, IGameEngineConfig } from '../types';

import { createLiveBattleEngine } from '../createLiveBattleEngine';
import { adapted, pilot } from './catalogBattle';

const DESIGNS = [
  'battlemechs/2-star-league/standard/Atlas AS7-D',
  'battlemechs/1-age-of-war/standard/Locust LCT-1V',
  'battlemechs/2-star-league/standard/Hunchback HBK-4G',
  'battlemechs/3-succession-wars/standard/Centurion CN9-A',
] as const;

/** Scattered light woods and low hills, or all plain ground. */
export function groundOn(
  size: { readonly radius: number; readonly halfWidth?: number },
  ground: 'mixed' | 'plain' = 'mixed',
): IHexGrid {
  const grid = createHexGrid(size);
  if (ground === 'plain') return grid;
  return {
    ...grid,
    hexes: new Map(
      [...grid.hexes].map(([key, hex]) => {
        const { q, r } = hex.coord;
        const draw = Math.abs((q * 73856093) ^ (r * 19349663)) % 100;
        return [
          key,
          {
            ...hex,
            terrain: draw < 15 ? 'light_woods' : 'clear',
            elevation: draw > 90 ? 1 : 0,
          },
        ];
      }),
    ),
  };
}

/** A new battle of `count` units a side. */
export function battleOn(
  grid: IHexGrid,
  count: number,
  config: Omit<IGameEngineConfig, 'grid'> = {},
): InteractiveSession {
  const roster: IGameUnit[] = [];
  const force = (side: GameSide): IAdaptedUnit[] =>
    Array.from({ length: count }, (_, i) => {
      const id = `${side}-${i}`;
      roster.push(pilot(id, side));
      return adapted(DESIGNS[i % DESIGNS.length]!, side, id);
    });
  const player = force(GameSide.Player);
  const opponent = force(GameSide.Opponent);
  return createLiveBattleEngine({
    seed: 987,
    turnLimit: 10,
    ...config,
    grid,
  }).createInteractiveSession(player, opponent, roster, undefined, {
    id: 'rectangle',
  });
}
