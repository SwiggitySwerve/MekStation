import type { IWorksRequest } from '@/types/battlefield/Battlefield';
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';
import type { Landform } from '@/types/battlefield/SiteProfile';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { TerrainPreset } from '@/types/encounter';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameCreatedPayload,
  type IGameEvent,
  type IHexGrid,
} from '@/types/gameplay';
import { UnitDesignError } from '@/types/unit/CombatUnitFamily';
import { AI_FINISHES_CRIPPLED as ID } from '@/utils/gameplay/aiFinishesCrippledId';
import {
  TRIAL_SITES,
  trialSite,
} from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { crossingGround } from '@/utils/gameplay/battlefield/crossing';
import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import { mainGround } from '@/utils/gameplay/battlefield/lanes';
import { openingFigures } from '@/utils/gameplay/battlefield/opening';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';
import {
  hasBothSides,
  sandboxSetupSchema,
} from '@/utils/gameplay/sandboxSetup';
import {
  createEncounterGrid,
  createGridFromHexTerrain,
  createGridWithTerrain,
  createRecoveredGridFromSession,
} from '@/utils/gameplay/sessionTerrain';

import type { InteractiveSession } from '../GameEngine';

import { adaptUnit } from '../adapters/CompendiumAdapter';
import { persistNewInteractiveSessionEvents } from '../InteractiveSession.sessionEvents';
import { createSandboxBattle } from '../sandboxBattle';
import { putBack } from '../sandboxResets';
import { runSpectatorTurn } from '../spectatorTurn';

const mockCatalogFault = new Error('The unit catalog could not be read');
jest.mock('@/services/units/CustomUnitApiService', () => ({
  // The library answers null for a design it no longer has.
  customUnitApiService: { getById: async () => null },
}));
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => {
      if (id === 'unreadable') throw mockCatalogFault;
      if (id === 'odd-design') return { id, unitType: 'Sea Serpent' };
      const data = [
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json'),
        require('../../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json'),
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Hunchback HBK-4G.json'),
        require('../../../../../public/data/units/battlemechs/3-succession-wars/standard/Centurion CN9-A.json'),
      ].find((unit) => unit.id === id);
      return data ? { ...data, variant: data.model } : null;
    },
  }),
}));
jest.mock('../InteractiveSession.sessionEvents', () => ({
  ...jest.requireActual('../InteractiveSession.sessionEvents'),
  persistNewInteractiveSessionEvents: jest.fn(),
}));

const pick = (unitId: string, designation: string): ISkirmishUnitSelection => ({
  unitId,
  designation,
  tonnage: 100,
  bv: 1000,
  pilot: null,
});
const atlas = pick('atlas-as7-d', 'Atlas AS7-D');
const locust = pick('locust-lct-1v', 'Locust LCT-1V');

const setup: ISandboxSetup = {
  version: 1,
  player: [atlas, locust],
  opponent: [atlas],
  map: {
    kind: 'preset',
    terrain: TerrainPreset.LightWoods,
    radius: 8,
    mapNumber: 7,
  },
  seed: 987,
};

const opening = (events: readonly IGameEvent[]) =>
  events[0]!.payload as IGameCreatedPayload;
/** Every unit of the battle has the weapons and legs of its design. */
const expectArmed = (battle: InteractiveSession) => {
  for (const { id } of battle.getSession().units) {
    expect(battle.getUnitWeapons(id).length).toBeGreaterThan(0);
    expect(battle.getMovementCapability(id)?.walkMP).toBeGreaterThan(0);
  }
};
/** The units the setup named, without their spares. */
const chosen = (battle: InteractiveSession) =>
  battle.getSession().units.filter((unit) => !unit.arrivesOnTurn);
const initiative = (battle: InteractiveSession) => {
  battle.advancePhase();
  return battle
    .getSession()
    .events.filter((e) => e.type === GameEventType.InitiativeRolled)
    .map((e) => e.payload);
};
/** An event without what differs between two runs of the same battle. */
const timeless = ({ id: _id, timestamp: _timestamp, ...event }: IGameEvent) =>
  event;

it('fights the chosen units on the chosen ground', async () => {
  const battle = await createSandboxBattle(setup);
  const session = battle.getSession();

  expectArmed(battle);
  expect(session.id).toBe('sandbox');
  expect(
    chosen(battle).map((u) => [u.id, u.side, u.gunnery, u.piloting]),
  ).toEqual([
    ['player-0-atlas-as7-d', GameSide.Player, 4, 5],
    ['player-1-locust-lct-1v', GameSide.Player, 4, 5],
    ['opponent-0-atlas-as7-d', GameSide.Opponent, 4, 5],
  ]);
  const expected = createEncounterGrid({
    radius: 8,
    terrain: TerrainPreset.LightWoods,
    mapNumber: 7,
  });
  expect(
    createGridFromHexTerrain(8, opening(session.events).hexTerrain ?? []).hexes,
  ).toEqual(expected.hexes);
});

const recipe = {
  site: trialSite('valley', 'river', { woods: 'usual', hills: 'usual' }),
  seed: 1234,
  radius: 8 as const,
  generatorVersion: GENERATOR_VERSION,
};
const generated: ISandboxSetup = {
  ...setup,
  map: { kind: 'generated', recipe },
};
const groundOf = (battle: InteractiveSession) =>
  createGridFromHexTerrain(
    8,
    opening(battle.getSession().events).hexTerrain ?? [],
  ).hexes;

it('fights on the map of the recipe', async () => {
  const made = generateBattlefield(recipe);
  if (!made.ok) throw new Error('seed 1234 must make a map');

  const battle = await createSandboxBattle(generated);

  expect(battle.getSession().config.mapRadius).toBe(8);
  expect(groundOf(battle)).toEqual(
    createGridFromHexTerrain(8, made.battlefield.hexes).hexes,
  );
});

it('follows the size, woods and hills of the recipe', async () => {
  const other = {
    ...recipe,
    site: trialSite('valley', 'river', { woods: 'more', hills: 'less' }),
    radius: 12 as const,
  };
  const made = generateBattlefield(other);
  if (!made.ok) throw new Error('seed 1234 must make a map');

  const battle = await createSandboxBattle({
    ...setup,
    map: { kind: 'generated', recipe: other },
  });

  expect(battle.getSession().config.mapRadius).toBe(12);
  expect(
    createGridFromHexTerrain(
      12,
      opening(battle.getSession().events).hexTerrain ?? [],
    ).hexes,
  ).toEqual(createGridFromHexTerrain(12, made.battlefield.hexes).hexes);
});

it('records a battle with generated field works as version 5, and no other', async () => {
  const versionOf = async (kind?: IWorksRequest['kind']) => {
    const battle = await createSandboxBattle({
      ...setup,
      map: {
        kind: 'generated',
        recipe: {
          ...recipe,
          ...(kind && { works: { kind, holder: 'south' } }),
        },
      },
    });
    return opening(battle.getSession().events).replayFidelityVersion;
  };
  const usual = await versionOf();
  expect(usual).toBeLessThan(5);
  expect(await versionOf('ramparts')).toBe(5);
  expect(await versionOf('ramparts_and_trenches')).toBe(5);
});

it('gives the same ground again after a reset', async () => {
  const first = await createSandboxBattle(generated);
  const second = await createSandboxBattle(generated);

  expect(groundOf(second)).toEqual(groundOf(first));
});

it('keeps a generated map only with a whole recipe', () => {
  const parses = (map: unknown) =>
    sandboxSetupSchema.safeParse({ ...setup, map }).success;

  expect(parses(generated.map)).toBe(true);
  expect(parses({ kind: 'generated' })).toBe(false);
  expect(
    parses({ kind: 'generated', recipe: { ...recipe, generatorVersion: 0 } }),
  ).toBe(false);
});

it('says which map could not be made', async () => {
  // A landform without a shape cannot be made, so no map of it comes.
  const unmade = {
    ...recipe,
    site: { ...recipe.site, landform: 'nowhere' as Landform },
  };

  await expect(
    createSandboxBattle({
      ...setup,
      map: { kind: 'generated', recipe: unmade },
    }),
  ).rejects.toThrow('Map 1234 could not be made. Try another map number.');
});

it('fights on a loaded board', async () => {
  const hexes = [
    {
      coordinate: { q: 0, r: 0 },
      elevation: 3,
      features: [],
    },
  ];
  const board = {
    name: 'Hill',
    radius: 5 as const,
    width: 11,
    height: 11,
    hexesOutside: 0,
    hexes,
    leftOut: [],
    simplified: [],
  };
  const session = (
    await createSandboxBattle({ ...setup, map: { kind: 'board', board } })
  ).getSession();

  expect(session.config.mapRadius).toBe(5);
  expect(
    createGridFromHexTerrain(5, opening(session.events).hexTerrain ?? []).hexes,
  ).toEqual(createGridFromHexTerrain(5, hexes).hexes);
});

it('starts the same battle again from the same setup', async () => {
  const first = await createSandboxBattle(setup);
  const second = await createSandboxBattle(setup);
  expect(timeless(second.getSession().events[0]!)).toEqual(
    timeless(first.getSession().events[0]!),
  );

  expect(first.getSession().config.seed).toBe(987);
  const rolls = initiative(first);
  expect(rolls).toHaveLength(1);
  expect(initiative(second)).toEqual(rolls);
});

it('throws other dice for another seed', async () => {
  const other = await createSandboxBattle({ ...setup, seed: 5 });

  expect(other.getSession().config.seed).toBe(5);
  expect(initiative(other)).not.toEqual(
    initiative(await createSandboxBattle(setup)),
  );
});

it.each([
  [undefined, true],
  [true, true],
  [false, false],
])(
  'finishes crippled units unless the setup says not to (%s)',
  async (finishCrippled, on) => {
    const battle = await createSandboxBattle({ ...setup, finishCrippled });

    expect(battle.getSession().config.optionalRules.includes(ID)).toBe(on);
    expect(
      sandboxSetupSchema.safeParse({ ...setup, finishCrippled }).success,
    ).toBe(true);
  },
);

it('keeps up to eight recently used units with the setup', () => {
  const recent = (length: number) =>
    sandboxSetupSchema.safeParse({
      ...setup,
      recent: Array.from({ length }, (_, i) => `unit-${i}`),
    }).success;

  expect(recent(8)).toBe(true);
  expect(recent(9)).toBe(false);
});

it('saves nothing', async () => {
  const battle = await createSandboxBattle(setup);
  const before = battle.getSession().events.length;
  battle.advancePhase();
  expect(battle.getSession().events.length).toBeGreaterThan(before);
  // Nor does a reset's correction leave the battle's own log.
  const moved = battle.getSession().events.length;
  battle.applyGmCorrection({
    family: 'heat',
    unitId: 'player-0-atlas-as7-d',
    heat: 9,
  });
  putBack(battle, { damage: true, heat: true, ammo: true });
  expect(battle.getSession().events.length).toBe(moved + 2);
  expect(persistNewInteractiveSessionEvents).not.toHaveBeenCalled();
});

it('gives two copies of one design their own ids', async () => {
  const battle = await createSandboxBattle({
    ...setup,
    player: [atlas, atlas],
  });
  const session = battle.getSession();
  expectArmed(battle);

  const ids = [0, 1].map((index) => `player-${index}-atlas-as7-d`);
  expect(
    chosen(battle)
      .slice(0, 2)
      .map((u) => u.id),
  ).toEqual(ids);
  expect(Object.keys(session.currentState.units)).toEqual(
    expect.arrayContaining(ids),
  );
  expect(Object.keys(session.currentState.units)).toHaveLength(3);
});

it('refuses to start without a design, naming every one that is missing', async () => {
  const ghost = pick('no-such-mech', 'Ghost GH-1');
  const shade = pick('no-such-mech-either', 'Shade SH-2');

  await expect(
    createSandboxBattle({ ...setup, player: [atlas, ghost] }),
  ).rejects.toThrow("Couldn't load Ghost GH-1. Remove it and try again.");
  await expect(
    createSandboxBattle({ ...setup, player: [ghost], opponent: [shade] }),
  ).rejects.toThrow(
    "Couldn't load Ghost GH-1 and Shade SH-2. Remove them and try again.",
  );
});

it.each([
  ['a deleted saved design', 'custom-gone'],
  ['a family no battle fields', 'capital:leviathan'],
  ['a catalog design of an unknown unit type', 'odd-design'],
])('names %s', async (_what, unitId) => {
  await expect(adaptUnit(unitId).then((d) => d!)).rejects.toBeInstanceOf(
    UnitDesignError,
  );
  await expect(
    createSandboxBattle({
      ...setup,
      player: [atlas, pick(unitId, 'Broken BR-1')],
    }),
  ).rejects.toThrow("Couldn't load Broken BR-1. Remove it and try again.");
});

it("passes on a fault that is not one design's", async () => {
  await expect(
    createSandboxBattle({
      ...setup,
      player: [atlas, pick('unreadable', 'Atlas AS7-K')],
    }),
  ).rejects.toBe(mockCatalogFault);
});

it('has no turn limit', async () => {
  const battle = await createSandboxBattle(setup);
  for (let turn = 0; turn < 5; turn++) runSpectatorTurn(battle);

  expect(battle.getState()).toMatchObject({
    turn: 6,
    phase: GamePhase.Initiative,
    status: GameStatus.Active,
  });
  expect(battle.isGameOver()).toBe(false);
});

it('accepts only a whole, known setup', () => {
  const parses = (value: unknown) =>
    sandboxSetupSchema.safeParse(value).success;
  const preset = setup.map as Extract<ISandboxSetup['map'], { kind: 'preset' }>;

  expect(parses(setup)).toBe(true);
  expect(parses({ ...setup, player: [] })).toBe(false);
  expect(parses({ ...setup, opponent: [] })).toBe(false);
  expect(parses({ ...setup, player: Array(4).fill(atlas) })).toBe(true);
  expect(parses({ ...setup, player: Array(5).fill(atlas) })).toBe(false);
  expect(parses({ ...setup, map: { ...preset, radius: 9 } })).toBe(false);
  expect(parses({ ...setup, map: { ...preset, mapNumber: 0 } })).toBe(false);
  expect(parses({ ...setup, map: { kind: 'board', board: {} } })).toBe(false);
  expect(parses({ ...setup, seed: -1 })).toBe(false);
  expect(parses({ ...setup, seed: 4294967296 })).toBe(false);
  expect(parses({ ...setup, player: [{ ...atlas, pilot: {} }] })).toBe(false);
  expect(parses({ ...setup, player: [{ ...atlas, extra: 1 }] })).toBe(false);
  expect(parses({ ...setup, extra: 1 })).toBe(false);
  expect(parses({ ...setup, map: { ...preset, extra: 1 } })).toBe(false);
});

it('says whether both sides of a setup have a unit', () => {
  expect(hasBothSides(setup)).toBe(true);
  expect(hasBothSides({ ...setup, player: [] })).toBe(false);
  expect(hasBothSides({ ...setup, opponent: [] })).toBe(false);
  expect(sandboxSetupSchema.safeParse({ ...setup, player: [] }).success).toBe(
    false,
  );
});

it('makes no battle of a setup with an empty side', async () => {
  await expect(createSandboxBattle({ ...setup, opponent: [] })).rejects.toThrow(
    'Choose at least one unit for each side.',
  );
});

/** The hexes of the battle's units that hold water or woods. */
const wetOrWooded = (battle: InteractiveSession) => {
  const { events, currentState } = battle.getSession();
  const ground = opening(events).hexTerrain ?? [];
  return Object.values(currentState.units).filter(({ position }) =>
    ground
      .find(
        ({ coordinate }) =>
          coordinate.q === position.q && coordinate.r === position.r,
      )
      ?.features.some(({ type }) => /water|woods/.test(type)),
  );
};

it('starts the first pair on dry, open ground of the first generated map', async () => {
  const battle = await createSandboxBattle({
    ...setup,
    player: [pick('hunchback-hbk-4g', 'Hunchback HBK-4G')],
    opponent: [pick('centurion-cn9-a', 'Centurion CN9-A')],
    map: {
      kind: 'generated',
      recipe: {
        site: trialSite('valley', 'river', { woods: 'usual', hills: 'usual' }),
        seed: 1,
        radius: 8,
        generatorVersion: GENERATOR_VERSION,
      },
    },
  });
  expect(wetOrWooded(battle)).toEqual([]);
});

it('leaves units in the woods of a preset map', async () => {
  const battle = await createSandboxBattle({
    ...setup,
    player: [atlas, locust, atlas, locust],
    opponent: [atlas, locust, atlas, locust],
  });
  expect(wetOrWooded(battle).length).toBeGreaterThan(0);
  for (const unit of opening(battle.getSession().events).units)
    expect(unit).not.toHaveProperty('startHex');
});

it.each([
  ['Long', TRIAL_SITES.valley!.river!, RECTANGLE_SIZES.long, 877],
  ['Wide', TRIAL_SITES.mountain_side!.none!, RECTANGLE_SIZES.wide, 851],
  ['Great Long', TRIAL_SITES.hills!.none!, RECTANGLE_SIZES.greatLong, 1527],
  ['Great Wide', TRIAL_SITES.valley!.river!, RECTANGLE_SIZES.greatWide, 1513],
] as const)(
  'fights on the generated %s map, and the record and the opening figures keep it',
  async (_shape, site, size, count) => {
    const made = generateBattlefield({
      site,
      seed: 7,
      ...size,
    });
    if (!made.ok) throw new Error('no map');
    const { recipe, hexes } = made.battlefield;
    const battle = await createSandboxBattle({
      ...setup,
      map: { kind: 'generated', recipe },
    });
    const ground = (grid: IHexGrid) =>
      [...grid.hexes].map(([key, { terrain, elevation }]) => [
        key,
        terrain,
        elevation,
      ]);
    const live = battle.getGrid();
    const session = battle.getSession();
    expect(live.hexes.size).toBe(count);
    expect(ground(live)).toEqual(
      ground(createGridWithTerrain(sizeOf(recipe), hexes)),
    );
    expect(ground(createRecoveredGridFromSession(session))).toEqual(
      ground(live),
    );
    const payload = opening(session.events);
    // Two units against one, all of them found on the rebuilt board.
    expect(openingFigures(payload)?.pairs).toBe(2);
    for (const { position } of Object.values(battle.getState().units))
      expect(live.hexes.has(`${position.q},${position.r}`)).toBe(true);
  },
);

it.each(['long', 'wide', 'greatLong', 'greatWide'] as const)(
  'starts both forces off the wall of a %s mountain side, where a walker can leave',
  async (shape) => {
    const size = RECTANGLE_SIZES[shape];
    for (let seed = 1; seed <= 6; seed++) {
      const made = generateBattlefield({
        site: TRIAL_SITES.mountain_side!.none!,
        seed,
        ...size,
      });
      if (!made.ok) throw new Error('no map');
      const { recipe, hexes } = made.battlefield;
      const battle = await createSandboxBattle({
        ...setup,
        player: [atlas, locust, atlas, locust],
        opponent: [atlas, locust, atlas, locust],
        map: { kind: 'generated', recipe },
      });
      const { board, moves } = crossingGround(hexes, size);
      const walk = mainGround(board, moves.walk.steps);
      const grid = battle.getGrid();
      const shut = Object.values(battle.getState().units).filter(
        ({ position }) =>
          // The shelf ends at level 5.
          grid.hexes.get(coordToKey(position))!.elevation > 5 ||
          !walk.has(board.at(position.q, position.r)),
      );
      expect({ seed, shut: shut.map(({ id }) => id) }).toEqual({
        seed,
        shut: [],
      });
    }
  },
  30_000,
);
