/**
 * The map keeps its terrain list until a hex changes. Here that list is
 * compared, over whole battles and many random changes, with one built from
 * nothing: from the recorded events, never from what the map kept.
 */
import { renderHook } from '@testing-library/react';

import type { IAdaptedUnit } from '@/engine/types';
import type { IGameState, IHex, IHexGrid } from '@/types/gameplay';

import { adapted, pilot } from '@/engine/__tests__/catalogBattle';
import { GameEngine } from '@/engine/GameEngine';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GameSide,
  type ITerrainChangedPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { TAC_OPS_BATTLE_WRECK_OPTIONAL_RULE_KEY } from '@/utils/gameplay/battlefieldWreckTerrain';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import {
  copySessionGrid,
  createRecoveredGridFromSession,
  hexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { applyTerrainOverridesToGrid } from '@/utils/gameplay/terrainState';

import { useBoardTerrain } from '../GameplayLayout.boardTerrain';

type Overrides = NonNullable<IGameState['terrainOverrides']>;
interface IBoard {
  readonly grid: IHexGrid;
  readonly overrides: Overrides | undefined;
}

/** The page's map, which lives on while the battle changes. */
function openMap(board: IBoard) {
  const { result, rerender } = renderHook(
    ({ grid, overrides }: IBoard) => useBoardTerrain(grid, overrides),
    { initialProps: board },
  );
  return (next: IBoard) => {
    rerender(next);
    return result.current;
  };
}

const fresh = ({ grid, overrides }: IBoard) =>
  hexTerrainFromGrid(
    applyTerrainOverridesToGrid(copySessionGrid(grid), overrides),
  );

const building = (cf: number, id: string) =>
  terrainStringFromFeatures([
    {
      type: TerrainType.Building,
      level: 1,
      buildingId: id,
      constructionFactor: cf,
    },
  ]);

/** Woods to burn, houses too weak to stand in, and hills between them. */
function town(radius: number, random: SeededRandom): IHexGrid {
  const grid = createMinimalGrid(radius);
  const hexes = new Map<string, IHex>();
  for (const [key, hex] of grid.hexes) {
    const kind = random.nextInt(10);
    const terrain =
      kind < 4
        ? TerrainType.LightWoods
        : kind < 7
          ? building(15, `house-${key}`)
          : hex.terrain;
    hexes.set(key, { ...hex, terrain, elevation: random.nextInt(2) });
  }
  return { ...grid, hexes };
}

/** Its shots that miss set the woods on fire. */
const locust = (id: string) =>
  adapted(
    'battlemechs/1-age-of-war/standard/Locust LCT-1V',
    GameSide.Opponent,
    id,
  );

/** Falls at the first hit and is heavy enough for its wreck to change the hex. */
function wreck(id: string): IAdaptedUnit {
  const unit = adapted(
    'battlemechs/2-star-league/standard/Hunchback HBK-4G',
    GameSide.Opponent,
    id,
  );
  const all = (points: number, of: IAdaptedUnit['armor']) =>
    Object.fromEntries(Object.keys(of).map((at) => [at, points]));
  return {
    ...unit,
    armor: all(1, unit.armor),
    structure: all(2, unit.structure),
  };
}

describe('the terrain a local battle draws', () => {
  // The battle changes its own grid in place, so the page sees the same grid
  // all the time and only the battle's state says that something changed.
  it('is the recorded terrain after every step of whole battles', () => {
    // Every way in which a battle changes its ground.
    const wanted = [
      'battlefield_wreckage',
      'damageable_cover_hit',
      'fire',
      'smoke',
      'weapons_fire',
    ];
    const reasons = new Set<string>();
    // Whether woods catch fire is up to the dice, so more battles follow until
    // all of them have been seen.
    for (
      let round = 0;
      round < 12 && reasons.size < wanted.length;
      round += 1
    ) {
      const seed = 13 + Math.floor(round / 2);
      const foe = round % 2 === 0 ? locust : wreck;
      const units = (['a', 'b', 'c'] as const).flatMap((id, index) => [
        {
          ...adapted(
            'battlemechs/2-star-league/standard/Atlas AS7-D',
            GameSide.Player,
            `mine-${id}`,
          ),
          position: { q: index - 1, r: 3 },
          facing: Facing.North,
        },
        {
          ...foe(`theirs-${id}`),
          position: { q: 1 - index, r: -3 },
          facing: Facing.South,
        },
      ]);
      const mine = units.filter(({ side }) => side === GameSide.Player);
      const theirs = units.filter(({ side }) => side === GameSide.Opponent);
      const battle = new GameEngine({
        seed,
        mapRadius: 5,
        turnLimit: 6,
        grid: town(5, new SeededRandom(seed)),
        optionalRules: [START_FIRES, TAC_OPS_BATTLE_WRECK_OPTIONAL_RULE_KEY],
      }).createInteractiveSession(
        mine,
        theirs,
        units.map(({ id, side }) => pilot(id, side)),
      );
      const now = (): IBoard => ({
        grid: battle.getGrid(),
        overrides: battle.getSession().currentState.terrainOverrides,
      });
      const draw = openMap(now());
      const check = () => {
        const drawn = draw(now());
        expect(drawn).toEqual(
          hexTerrainFromGrid(
            createRecoveredGridFromSession(battle.getSession()),
          ),
        );
      };
      check();
      for (let step = 0; step < 60 && !battle.isGameOver(); step += 1) {
        battle.runAITurn(GameSide.Player);
        check();
        battle.runAITurn(GameSide.Opponent);
        check();
        battle.advancePhase();
        check();
      }
      for (const { type, payload } of battle.getSession().events)
        if (type === GameEventType.TerrainChanged)
          reasons.add((payload as ITerrainChangedPayload).reason);
    }
    expect([...reasons].sort()).toEqual(wanted);
  }, 120_000);
});

describe('the terrain a server battle draws', () => {
  // Every event brings a new session with a new grid and new overrides, equal
  // to the last ones or not. A rewind or a corrected record takes changes back.
  it('is the terrain of the last session received, whatever came before', () => {
    const grounds = [
      TerrainType.Clear,
      TerrainType.Rough,
      TerrainType.Rubble,
      'light_woods',
      'light_woods,fire',
      'light_woods,smoke',
      building(40, 'house'),
      building(15, 'house'),
      building(15, 'barn'),
    ];
    let kept = 0;
    let replaced = 0;
    for (const seed of [1, 2, 3, 4]) {
      const random = new SeededRandom(seed);
      const pick = <T,>(list: readonly T[]): T =>
        list[random.nextInt(list.length)];
      const board = town(3, random);
      const keys = [...board.hexes.keys()];
      let state: Overrides | undefined;
      const history: (Overrides | undefined)[] = [state];
      const received = (): IBoard => ({
        grid: copySessionGrid(board),
        overrides: state && { ...state },
      });
      const draw = openMap(received());
      let before = draw(received());
      for (let step = 0; step < 400; step += 1) {
        const kind = random.nextInt(10);
        const key = pick(keys);
        const hex = board.hexes.get(key)!;
        if (kind < 5) {
          state = {
            ...state,
            [key]: { hex: hex.coord, terrain: pick(grounds) },
          };
        } else if (kind < 7) {
          // Only the height changes: a crater, or a floor that gave way.
          state = {
            ...state,
            [key]: {
              hex: hex.coord,
              terrain: state?.[key]?.terrain ?? hex.terrain,
              elevation: random.nextInt(5) - 2,
            },
          };
        } else if (kind < 8) {
          state = pick(history);
        }
        history.push(state);
        const next = received();
        const wanted = fresh(next);
        const after = draw(next);
        expect(after).toEqual(wanted);
        if (after === before) kept += 1;
        else replaced += 1;
        before = after;
      }
    }
    expect(kept).toBeGreaterThan(100);
    expect(replaced).toBeGreaterThan(100);
  });
});
