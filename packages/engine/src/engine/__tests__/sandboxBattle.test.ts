import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { TerrainPreset } from '@/types/encounter';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameCreatedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { sandboxSetupSchema } from '@/utils/gameplay/sandboxSetup';
import {
  createEncounterGrid,
  createGridFromHexTerrain,
} from '@/utils/gameplay/sessionTerrain';

import { persistNewInteractiveSessionEvents } from '../InteractiveSession.sessionEvents';
import { createSandboxBattle } from '../sandboxBattle';
import { runSpectatorTurn } from '../spectatorTurn';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => {
      const data = [
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json'),
        require('../../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json'),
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
/** An event without what differs between two runs of the same battle. */
const timeless = ({ id: _id, timestamp: _timestamp, ...event }: IGameEvent) =>
  event;

it('fights the chosen units on the chosen ground', async () => {
  const session = (await createSandboxBattle(setup)).getSession();

  expect(session.id).toBe('sandbox');
  expect(
    session.units.map((u) => [u.id, u.side, u.gunnery, u.piloting]),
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

  first.advancePhase();
  second.advancePhase();
  const rolls = (events: readonly IGameEvent[]) =>
    events
      .filter((e) => e.type === GameEventType.InitiativeRolled)
      .map((e) => e.payload);
  expect(rolls(first.getSession().events)).toHaveLength(1);
  expect(rolls(second.getSession().events)).toEqual(
    rolls(first.getSession().events),
  );
});

it('saves nothing', async () => {
  const battle = await createSandboxBattle(setup);
  const before = battle.getSession().events.length;
  battle.advancePhase();
  expect(battle.getSession().events.length).toBeGreaterThan(before);
  expect(persistNewInteractiveSessionEvents).not.toHaveBeenCalled();
});

it('gives two copies of one design their own ids', async () => {
  const session = (
    await createSandboxBattle({ ...setup, player: [atlas, atlas] })
  ).getSession();

  const ids = [0, 1].map((index) => `player-${index}-atlas-as7-d`);
  expect(session.units.slice(0, 2).map((u) => u.id)).toEqual(ids);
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
});
