/**
 * The grid of a battle: a generated map has its convoy's road, and the picture
 * before a battle has the hexes the battle opens with.
 */
import type {
  BattlefieldRadius,
  IBattlefieldNeeds,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
import type { SandboxMap } from '@/types/battlefield/SandboxSetup';
import type {
  EncounterMission,
  MissionSide,
} from '@/types/scenario/BattleMission';

import { pilot } from '@/engine/__tests__/catalogBattle';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainPreset } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { missionVictoryToken } from '@/utils/gameplay/objectives/missionCondition';
import {
  createEncounterGrid,
  createRecoveredGridFromSession,
  hexTerrainFromGrid,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

import { asImportedBoard } from '../asBoard';
import { boardOf } from '../board';
import { layConvoyRoad } from '../convoyWay';
import { startRowsOf, stepsOn } from '../crossing';
import { type IBattlefieldDraft, newDraft } from '../draft';
import {
  battlefieldOf,
  GENERATOR_VERSION,
  generateBattlefield,
} from '../generate';
import { prepareBattlefield } from '../prepare';
import { newWork } from '../settlement/site';
import { ICE, mapOf, water } from './maps';
import { TRIAL_SITES } from './trialSites';

jest.mock('../convoyWay', () => {
  const real =
    jest.requireActual<typeof import('../convoyWay')>('../convoyWay');
  return { ...real, layConvoyRoad: jest.fn(real.layConvoyRoad) };
});
const realRoad =
  jest.requireActual<typeof import('../convoyWay')>(
    '../convoyWay',
  ).layConvoyRoad;

const RIVER = TRIAL_SITES.valley!.river!;
const FROZEN = { ...RIVER, water: 'frozen_river', celsius: -20 } as const;

const convoyOf = (attacker: MissionSide): EncounterMission => ({
  kind: 'convoy',
  attacker,
});

const has = (hex: IHexTerrain, type: TerrainType): boolean =>
  hex.features.some((feature) => feature.type === type);
const paved = (hex: IHexTerrain): boolean =>
  has(hex, TerrainType.Road) || has(hex, TerrainType.Bridge);

/**
 * The road hexes wheels reach from the trucks' row by road hexes alone, by
 * index, with the board and the hexes by the same index.
 */
function drivenRoad(
  hexes: readonly IHexTerrain[],
  radius: number,
  row: number,
) {
  const board = boardOf(hexagonOf(radius));
  const at = new Array<IHexTerrain>(board.count);
  for (const hex of hexes)
    at[board.at(hex.coordinate.q, hex.coordinate.r)] = hex;
  const steps = stepsOn(hexes, hexagonOf(radius), 'wheeled');
  const onRow = at.flatMap((hex, i) => (hex.coordinate.r === row ? [i] : []));
  const middle = onRow.toSorted(
    (a, b) => Math.abs(board.u[a]!) - Math.abs(board.u[b]!),
  )[0]!;
  const from = (start: number) => {
    const reached = new Set([start]);
    for (const i of reached)
      for (let k = 0; k < 6; k++) {
        const next = board.beside[i * 6 + k]!;
        if (next >= 0 && steps[i * 6 + k] && paved(at[next]!))
          reached.add(next);
      }
    return reached;
  };
  return { board, at, onRow, middle, from };
}

describe.each([5, 8, 12, 17] as const)(
  'a convoy on a generated map, radius %i',
  (radius) => {
    it.each(['player', 'opponent'] as const)(
      'drives the %s’s trucks from their row to the far edge',
      (attacker) => {
        const mission = convoyOf(attacker);
        const rows = startRowsOf(
          hexagonOf(radius),
          convoyDeployRow(mission, radius),
        );
        const row = attacker === 'player' ? rows.south : rows.north;
        let crossed = 0;
        for (const site of [RIVER, FROZEN])
          for (let seed = 1; seed <= 10; seed++) {
            const result = generateBattlefield(
              { site, seed, radius },
              { rows, convoy: attacker },
            );
            if (!result.ok) throw new Error(`no map for seed ${seed}`);
            const { hexes } = result.battlefield;
            const road = drivenRoad(hexes, radius, row);
            const there = road.from(road.middle);
            const far = -Math.sign(row) * radius;
            expect({
              seed,
              reaches: Array.from(there).some(
                (i) => road.at[i]!.coordinate.r === far,
              ),
              cutOff: road.onRow.filter((i) => !road.from(i).has(road.middle)),
            }).toEqual({ seed, reaches: true, cutOff: [] });
            crossed += Array.from(there).filter((i) =>
              has(road.at[i]!, TerrainType.Water),
            ).length;
          }
        // The valley's river lies across some of these roads.
        expect(crossed).toBeGreaterThan(0);
      },
    );
  },
);

it('starts the trucks of a generated map on its road', () => {
  const mission = convoyOf('opponent');
  const grid = createEncounterGrid({
    radius: 12,
    recipe: recipeOf(3, 12),
    mission,
    deployRow: undefined,
  });
  const { currentState } = createGameSession(
    {
      mapRadius: 12,
      turnLimit: 0,
      victoryConditions: [missionVictoryToken(mission)],
      optionalRules: [],
    },
    ['a', 'b', 'c', 'd'].map((id) => pilot(id, GameSide.Opponent)),
    { hexTerrain: seedHexTerrainFromGrid(grid) },
  );
  for (const { position } of Object.values(currentState.units)) {
    expect(position.r).toBe(-11);
    expect(grid.hexes.get(coordToKey(position))?.terrain).toMatch(
      /road|bridge/,
    );
  }
});

/** Flat ground of radius 12 with the trucks of the south side on row 11. */
const flat = () =>
  newWork(
    newDraft(
      RIVER,
      hexagonOf(12),
      new SeededRandom(1),
      startRowsOf(hexagonOf(12), 11),
    ),
    new SeededRandom(1),
  );

it('cuts its road through a wall no truck could climb and bridges a river', () => {
  const work = flat();
  const { draft } = work;
  for (let i = 0; i < draft.board.count; i++) {
    if (draft.board.r[i] === 0) draft.level[i] = 3;
    if (draft.board.r[i] === 4) draft.depth[i] = 2;
  }
  expect(layConvoyRoad(work, 'player')()).toBe(true);
  const onRiver = Array.from(draft.built).filter(
    ([i]) => draft.board.r[i] === 4,
  );
  expect(onRiver.map(([, built]) => built[0]!.type)).toContain(
    TerrainType.Bridge,
  );
});

it('says that there is no road where a ridge closes the way', () => {
  const work = flat();
  const { draft } = work;
  const crest = new Set(
    Array.from({ length: draft.board.count }, (_, i) => i).filter(
      (i) => draft.board.r[i] === 0,
    ),
  );
  draft.ridge = { across: true, crest, passes: new Set(), foot: [] };
  expect(layConvoyRoad(work, 'player')()).toBe(false);
});

function recipeOf(seed: number, radius: BattlefieldRadius): IBattlefieldRecipe {
  return { site: RIVER, seed, radius, generatorVersion: GENERATOR_VERSION };
}

/** The board as a player would load it. */
const loaded = (hexes: readonly IHexTerrain[], radius: number): SandboxMap => ({
  kind: 'board',
  board: asImportedBoard(hexes, hexagonOf(radius), 'Loaded'),
});

const hill = mapOf(12, (q, r) =>
  q === 0 && Math.abs(r) < 4 ? { elevation: 3 } : undefined,
);

interface ICase {
  readonly name: string;
  readonly map: SandboxMap;
  readonly mission?: EncounterMission;
  /** The deploy row a battle with hidden forces records. */
  readonly deployRow?: number;
}

const CASES: readonly ICase[] = [
  { name: 'usual', map: { kind: 'generated', recipe: recipeOf(5, 12) } },
  {
    name: 'hidden',
    map: { kind: 'generated', recipe: recipeOf(5, 12) },
    deployRow: hiddenDeployRow(12),
  },
  {
    name: 'convoy',
    map: { kind: 'generated', recipe: recipeOf(5, 12) },
    mission: convoyOf('player'),
  },
  { name: 'loaded board', map: loaded(hill, 12) },
  {
    name: 'loaded board with a convoy',
    map: loaded(hill, 12),
    mission: convoyOf('opponent'),
  },
  {
    name: 'preset',
    map: { kind: 'preset', terrain: TerrainPreset.Urban, radius: 12 },
  },
  {
    name: 'preset with a convoy',
    map: { kind: 'preset', terrain: TerrainPreset.Urban, radius: 12 },
    mission: convoyOf('player'),
  },
];

it.each(CASES)(
  'shows before the battle the hexes it opens with: $name',
  ({ map, mission, deployRow }) => {
    const radius = 12;
    const row = deployRow ?? convoyDeployRow(mission, radius);
    const needs: IBattlefieldNeeds = {
      radius,
      ...(mission && { mission }),
      rows: startRowsOf(hexagonOf(radius), row),
    };
    const preview = prepareBattlefield(map, needs);
    const grid =
      map.kind === 'generated'
        ? createEncounterGrid({
            radius,
            mission,
            recipe: map.recipe,
            deployRow,
          })
        : createEncounterGrid({
            radius,
            mission,
            deployRow,
            ...(map.kind === 'board'
              ? { board: map.board }
              : { terrain: map.terrain }),
          });
    const session = createGameSession(
      {
        mapRadius: radius,
        turnLimit: 0,
        victoryConditions: mission ? [missionVictoryToken(mission)] : [],
        optionalRules: [],
        ...(deployRow !== undefined && { deployRow }),
      },
      [pilot('p', GameSide.Player), pilot('o', GameSide.Opponent)],
      { hexTerrain: seedHexTerrainFromGrid(grid) },
    );
    const opened = hexTerrainFromGrid(createRecoveredGridFromSession(session));

    expect(preview.radius).toBe(radius);
    expect(preview.hexes).toEqual(hexTerrainFromGrid(grid));
    const byHex = (hexes: readonly IHexTerrain[]) =>
      new Map(hexes.map((hex) => [coordToKey(hex.coordinate), hex]));
    expect(byHex(opened)).toEqual(byHex(preview.hexes));
    if (map.kind === 'generated') {
      const made = generateBattlefield(map.recipe, {
        rows: needs.rows,
        ...(mission && { convoy: mission.attacker }),
      });
      if (!made.ok) throw new Error('no map');
      expect(byHex(preview.hexes)).toEqual(byHex(made.battlefield.hexes));
      expect(preview.faults).toEqual([]);
    }
  },
);

const usual = (radius: number): IBattlefieldNeeds => ({
  radius,
  rows: startRowsOf(hexagonOf(radius)),
});
const faultsOf = (hexes: readonly IHexTerrain[]) =>
  prepareBattlefield(loaded(hexes, 8), usual(8)).faults;

it('finds nothing to warn of on a sound loaded board', () => {
  expect(faultsOf(mapOf(8))).toEqual([]);
});

it('warns of thin ice on a start row and never refuses the board', () => {
  const iced = mapOf(8, (q, r) =>
    r === 5 && q === -2 ? water(2, ICE) : undefined,
  );
  const prepared = prepareBattlefield(loaded(iced, 8), usual(8));
  expect(prepared.faults).toEqual([
    {
      guarantee: 'start_room',
      text: 'Your side has thin ice on 1 hex of its start row, where vehicles can break through.',
    },
  ]);
  expect(prepared.hexes).toHaveLength(iced.length);
});

it('warns of a loaded board with no way across, on the rows of the battle', () => {
  const walled = mapOf(8, (_q, r) => (r === 6 ? { elevation: 3 } : undefined));
  expect(faultsOf(walled)).toEqual([]);
  const hidden = prepareBattlefield(loaded(walled, 8), {
    radius: 8,
    rows: startRowsOf(hexagonOf(8), hiddenDeployRow(8)),
  });
  expect(hidden.faults.map((fault) => fault.guarantee)).toContain(
    'wheeled_route',
  );
});

it('says when the map of a recipe cannot be made', () => {
  const recipe = {
    ...recipeOf(1, 8),
    site: { ...RIVER, landform: 'atoll' as never },
  };
  expect(() =>
    prepareBattlefield({ kind: 'generated', recipe }, usual(8)),
  ).toThrow('Map 1 could not be made. Try another map number.');
  expect(() =>
    prepareBattlefield(
      { kind: 'generated', recipe: recipeOf(1, 8) },
      usual(12),
    ),
  ).toThrow('A map of radius 8 cannot be used for a battle of radius 12.');
});

it('refuses the recipe of another version of the generator', () => {
  const recipe = {
    ...recipeOf(5, 8),
    generatorVersion: GENERATOR_VERSION + 1,
  };
  expect(() =>
    prepareBattlefield({ kind: 'generated', recipe }, usual(8)),
  ).toThrow(
    'Map 5 was made by another version of the map generator. Choose a new map.',
  );
});

it('remembers the map with a convoy apart from the one without', () => {
  const recipe = recipeOf(7, 12);
  const rows = startRowsOf(hexagonOf(12), 11);
  const plain = battlefieldOf(recipe, { rows });
  const convoy = battlefieldOf(recipe, { rows, convoy: 'player' });
  expect(convoy).not.toEqual(plain);
  expect(convoy).toEqual(
    generateBattlefield(recipe, { rows, convoy: 'player' }),
  );
});

/** Puts a cliff into the road where it crosses the middle row. */
function breakRoad(draft: IBattlefieldDraft): void {
  for (const i of draft.built.keys())
    if (draft.board.r[i] === 0) draft.level[i] = draft.level[i]! + 9;
}

it('sees that a road broken after it was laid cannot be driven', () => {
  const work = flat();
  const drivable = layConvoyRoad(work, 'player');
  expect(drivable()).toBe(true);
  breakRoad(work.draft);
  expect(drivable()).toBe(false);
});

it('refuses a try whose road cannot be driven', () => {
  jest.mocked(layConvoyRoad).mockImplementationOnce((work, attacker) => {
    const drivable = realRoad(work, attacker);
    breakRoad(work.draft);
    return drivable;
  });
  const tries: string[][] = [];
  generateBattlefield(
    recipeOf(3, 12),
    { rows: startRowsOf(hexagonOf(12), 11), convoy: 'player' },
    (faults) => tries.push(faults.map((fault) => fault.text)),
  );
  expect(tries[0]).toContain('The convoy cannot drive its road.');
});

describe.each([5, 8, 12, 17] as const)(
  'a convoy with hidden forces on a generated map, radius %i',
  (radius) => {
    it.each(['player', 'opponent'] as const)(
      'has the %s’s trucks on its road',
      (attacker) => {
        const mission = convoyOf(attacker);
        const deployRow = hiddenDeployRow(radius);
        const row = attacker === 'player' ? deployRow : -deployRow;
        const side =
          attacker === 'player' ? GameSide.Player : GameSide.Opponent;
        for (let seed = 1; seed <= 5; seed++) {
          const grid = createEncounterGrid({
            radius,
            recipe: recipeOf(seed, radius),
            mission,
            deployRow,
          });
          const road = drivenRoad(hexTerrainFromGrid(grid), radius, row);
          expect(
            road.onRow.filter((i) => !road.from(i).has(road.middle)),
          ).toEqual([]);
          expect(
            Array.from(road.from(road.middle)).some(
              (i) => road.at[i]!.coordinate.r === -Math.sign(row) * radius,
            ),
          ).toBe(true);
          const { currentState } = createGameSession(
            {
              mapRadius: radius,
              turnLimit: 0,
              victoryConditions: [missionVictoryToken(mission)],
              optionalRules: [],
              deployRow,
            },
            ['a', 'b', 'c', 'd'].map((id) => pilot(id, side)),
            { hexTerrain: seedHexTerrainFromGrid(grid) },
          );
          for (const { position } of Object.values(currentState.units)) {
            expect(position.r).toBe(row);
            expect(grid.hexes.get(coordToKey(position))?.terrain).toMatch(
              /road|bridge/,
            );
          }
        }
      },
    );
  },
);

it('keeps the trucks of a generated convoy on a bridge when open starts are asked', () => {
  const mission = convoyOf('opponent');
  const opened = (seed: number, preferOpenStarts: boolean) => {
    const grid = createEncounterGrid({
      radius: 12,
      recipe: recipeOf(seed, 12),
      mission,
      deployRow: undefined,
    });
    const { currentState } = createGameSession(
      {
        mapRadius: 12,
        turnLimit: 0,
        victoryConditions: [missionVictoryToken(mission)],
        optionalRules: [],
      },
      ['a', 'b', 'c', 'd'].map((id) => pilot(id, GameSide.Opponent)),
      { hexTerrain: seedHexTerrainFromGrid(grid), preferOpenStarts },
    );
    const positions = Object.values(currentState.units).map(
      (unit) => unit.position,
    );
    const onBridge = positions.some((position) =>
      grid.hexes.get(coordToKey(position))?.terrain.includes('bridge'),
    );
    return { positions, onBridge };
  };
  const seed = Array.from({ length: 200 }, (_, n) => n + 1).find(
    (each) => opened(each, false).onBridge,
  )!;
  expect(seed).toBeDefined();
  expect(opened(seed, true).positions).toEqual(opened(seed, false).positions);
});

it('makes the caller say the deploy row of a recipe and the needs of a map', () => {
  const recipe = recipeOf(1, 8);
  // Never run: the type check is the test.
  const calls = () => {
    // @ts-expect-error A recipe comes with its deploy row, undefined or not.
    createEncounterGrid({ radius: 8, recipe });
    createEncounterGrid({ radius: 8, recipe, deployRow: undefined });
    createEncounterGrid({ radius: 8 });
    // @ts-expect-error A plain picture is asked for with undefined on purpose.
    battlefieldOf(recipe);
    battlefieldOf(recipe, undefined);
  };
  expect(calls).toBeDefined();
});

it('refuses a map with works, which only the sandbox takes', () => {
  const recipe = {
    ...recipeOf(1, 8),
    works: { kind: 'ramparts', holder: 'south' } as const,
  };
  expect(() =>
    prepareBattlefield({ kind: 'generated', recipe }, usual(8)),
  ).toThrow('Ramparts can only be laid in the sandbox for now.');
});
