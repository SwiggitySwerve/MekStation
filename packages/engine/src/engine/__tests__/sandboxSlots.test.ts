/**
 * The spare units of a sandbox battle: every place opens with waiting copies
 * that only `respawn` brings in. Units are read from the published catalog.
 */
import type {
  ISandboxSetup,
  SandboxMap,
} from '@/types/battlefield/SandboxSetup';
import type {
  IGameSession,
  IHexCoordinate,
  IUnitGameState,
} from '@/types/gameplay';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { TerrainPreset } from '@/types/encounter';
import {
  Facing,
  GameEventType,
  GameStatus,
  type IGameCreatedPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { deriveState } from '@/utils/gameplay/gameState';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { isSpare, SPARE_ARRIVAL } from '@/utils/gameplay/spareUnits';
import { unitsWithoutStart } from '@/utils/gameplay/startHexes';

import type { InteractiveSession } from '../GameEngine';

import { createSandboxBattle } from '../sandboxBattle';
import { lostUnit } from '../sandboxResets';
import { respawn, sandboxSlots, spareHexes, takeAway } from '../sandboxSlots';
import { runSpectatorTurn } from '../spectatorTurn';
import { changeUnit, putAboard, readCatalogUnit } from './catalogBattle';

// A unit id of these battles is the file of the design under public/data/units.
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => {
      const data = jest
        .requireActual<typeof import('./catalogBattle')>('./catalogBattle')
        .readCatalogUnit(id);
      return { ...data, variant: data.model };
    },
  }),
}));

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
const HUNCHBACK = 'battlemechs/2-star-league/standard/Hunchback HBK-4G';
const CENTURION = 'battlemechs/3-succession-wars/standard/Centurion CN9-A';
const C3_MECH = 'battlemechs/4-clan-invasion/advanced/Crusader CRD-5K';
const TANK = "vehicles/Manticore Heavy Tank 'The Ballista'";
const VTOL = 'vehicles/Aeron Strike VTOL (BAP)';
const FIGHTER = 'aerospace/Ahab AHB-443';
const PLATOON = 'infantry/foot-platoon-rifle';
const BATTLE_ARMOR = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const PROTOMECH = 'protomechs/Centaur';
const SMALL_CRAFT = 'aerospace/Tigress Close Patrol Craft TIG-15';

const pick = (file: string): ISkirmishUnitSelection => ({
  unitId: file,
  designation: file.slice(file.lastIndexOf('/') + 1),
  tonnage: 100,
  bv: 1000,
  pilot: null,
});

const PLAIN: SandboxMap = {
  kind: 'preset',
  terrain: TerrainPreset.Clear,
  radius: 8,
  mapNumber: 7,
};

const open = (
  player: readonly string[],
  opponent: readonly string[] = [ATLAS],
  map: SandboxMap = PLAIN,
) => {
  const setup: ISandboxSetup = {
    version: 1,
    player: player.map(pick),
    opponent: opponent.map(pick),
    map,
    seed: 987,
  };
  return createSandboxBattle(setup);
};

const state = (battle: InteractiveSession) => battle.getSession().currentState;
const NOBODY: ReadonlySet<string> = new Set();
const slots = (battle: InteractiveSession, removed = NOBODY) =>
  sandboxSlots(battle.getSession(), removed);
/** The place of the unit whose design name is `designation`. */
const slotOf = (battle: InteractiveSession, designation: string) => {
  const unit = battle
    .getSession()
    .units.find(({ name }) => name === designation)!;
  return slots(battle).find(({ slot }) => slot === unit.id)!;
};
const onMap = (battle: InteractiveSession) => Object.keys(state(battle).units);
const waiting = (battle: InteractiveSession) =>
  Object.keys(state(battle).reinforcements ?? {});

/** Marks the unit destroyed where it stands, as fire would have. */
const destroy = (battle: InteractiveSession, unitId: string) =>
  changeUnit(battle, unitId, () => ({ destroyed: true }));

const eventCount = (battle: InteractiveSession) =>
  battle.getSession().events.length;

it('opens two against one as three on the map and nine waiting', async () => {
  const battle = await open([ATLAS, LOCUST]);

  expect(onMap(battle)).toHaveLength(3);
  expect(waiting(battle)).toHaveLength(9);
  expect(
    Object.values(state(battle).reinforcements!).every((held) => isSpare(held)),
  ).toBe(true);
  expect(isSpare({ turn: 5 })).toBe(false);
  expect(isSpare({ turn: SPARE_ARRIVAL })).toBe(true);
  expect(slots(battle).map((slot) => slot.spares.length)).toEqual([3, 3, 3]);

  for (let turn = 0; turn < 5; turn++) runSpectatorTurn(battle);

  expect(state(battle).turn).toBeGreaterThan(5);
  expect(waiting(battle)).toHaveLength(9);
});

it('starts the units of the opening where they started without spares', async () => {
  const hexes = (battle: InteractiveSession) =>
    onMap(battle).map((id) => [id, state(battle).units[id]!.position]);
  // Two places of one side, whose spares stand between them in the roster.
  const battle = await open([ATLAS, LOCUST], [HUNCHBACK, CENTURION]);

  // The columns the usual first hexes give two units of a side.
  expect(hexes(battle).map(([, at]) => at)).toEqual([
    { q: -2, r: 5 },
    { q: -1, r: 5 },
    { q: -2, r: -5 },
    { q: -1, r: -5 },
  ]);
  expect(
    unitsWithoutStart(
      battle.getSession().events[0]!.payload as IGameCreatedPayload,
    ),
  ).toEqual([]);
});

it('moves two tanks off the water as if there were no spares', async () => {
  const water = (q: number, r: number) => ({
    coordinate: { q, r },
    elevation: 0,
    features: [{ type: TerrainType.Water, level: 2 }],
  });
  const map = lakeBoard();
  if (map.kind !== 'board') throw new Error('a board');
  // Both usual start hexes and all of the second tank's neighbours but one.
  const hexes = [
    water(-2, 5),
    water(-1, 5),
    water(0, 4),
    water(0, 5),
    water(-1, 6),
    water(-2, 6),
  ];
  const battle = await open([TANK, TANK], [ATLAS], {
    ...map,
    board: { ...map.board, hexes },
  });

  const second = state(battle).units[`player-1-${TANK}`]!.position;

  expect(hexDistance(second, { q: -1, r: 5 })).toBe(1);
});

it('brings a fresh copy of a destroyed unit to the nearest free hex', async () => {
  const battle = await open([ATLAS, LOCUST]);
  const locust = slotOf(battle, 'Locust LCT-1V');
  const whole = state(battle).units[locust.unitId]!;
  destroy(battle, locust.unitId);
  expect(state(battle).units[locust.unitId]!.destroyed).toBe(true);
  expect(slotOf(battle, 'Locust LCT-1V').wanted).toBe(true);

  expect(respawn(battle, locust)).toBeUndefined();

  const after = slotOf(battle, 'Locust LCT-1V');
  expect(after).toMatchObject({
    slot: locust.slot,
    side: 'player',
    unitId: `${locust.slot}-spare-1`,
    spares: [`${locust.slot}-spare-2`, `${locust.slot}-spare-3`],
    wanted: true,
  });
  const fresh = state(battle).units[after.unitId]!;
  expect(fresh.armor).toEqual(whole.armor);
  expect(fresh.destroyed).toBe(false);
  expect(fresh.facing).toBe(Facing.North);
  // The wreck frees its hex, so that is the nearest one.
  expect(fresh.position).toEqual(whole.position);
});

it('stands the fresh unit beside a hex that is taken, smallest q first', async () => {
  const battle = await open([ATLAS]);
  const [atlas] = slots(battle);
  const home = state(battle).units[atlas!.unitId]!.position;
  // Alive and standing on its own start hex: taken away, then brought back.
  expect(takeAway(battle, atlas!)).toBeUndefined();
  changeUnit(battle, 'opponent-0-' + ATLAS, () => ({ position: home }));

  expect(respawn(battle, slots(battle)[0]!)).toBeUndefined();

  const { position } = state(battle).units[`${atlas!.slot}-spare-1`]!;
  expect(position).toEqual({ q: home.q - 1, r: home.r });
});

it('faces the enemy spare south', async () => {
  const battle = await open([ATLAS]);
  const enemy = slots(battle).find(({ side }) => side === 'opponent')!;
  destroy(battle, enemy.unitId);

  expect(respawn(battle, enemy)).toBeUndefined();

  expect(state(battle).units[`${enemy.slot}-spare-1`]!.facing).toBe(
    Facing.South,
  );
});

it('says when a unit is still in the battle', async () => {
  const battle = await open([LOCUST]);
  const before = eventCount(battle);

  expect(respawn(battle, slots(battle)[0]!)).toBe(
    'Locust LCT-1V is still in the battle.',
  );
  expect(eventCount(battle)).toBe(before);
});

it('runs out of spares after three', async () => {
  const battle = await open([LOCUST]);
  for (let time = 1; time <= 3; time++) {
    destroy(battle, slots(battle)[0]!.unitId);
    expect(respawn(battle, slots(battle)[0]!)).toBeUndefined();
  }
  destroy(battle, slots(battle)[0]!.unitId);

  expect(respawn(battle, slots(battle)[0]!)).toBe(
    'No spares are left for Locust LCT-1V. Reset the battle to get them back.',
  );
});

/** A lake under part of the player's ground, everything else dry. */
const lakeBoard = (): SandboxMap => ({
  kind: 'board',
  board: {
    name: 'Lake',
    radius: 8,
    width: 17,
    height: 17,
    hexesOutside: 0,
    hexes: [
      {
        coordinate: { q: 0, r: 2 },
        elevation: 0,
        features: [{ type: TerrainType.Water, level: 2 }],
      },
    ],
    leftOut: [],
    simplified: [],
  },
});

it('refuses a hex that is taken, off the map or deep water for a tank', async () => {
  const battle = await open([TANK], [ATLAS], lakeBoard());
  const [tank] = slots(battle);
  const enemy = state(battle).units[`opponent-0-${ATLAS}`]!;
  destroy(battle, `opponent-0-${ATLAS}`);
  const enemySpare = slots(battle)[1]!;
  expect(respawn(battle, enemySpare)).toBeUndefined();
  takeAway(battle, tank!);
  const before = eventCount(battle);
  const spare = slots(battle)[0]!.spares[0]!;
  const allowed = spareHexes(battle, spare).map(coordToKey);

  for (const at of [enemy.position, { q: 20, r: 0 }, { q: 0, r: 2 }]) {
    expect(allowed).not.toContain(coordToKey(at));
    expect(respawn(battle, slots(battle)[0]!, at)).toBe(
      "Manticore Heavy Tank 'The Ballista' cannot stand there.",
    );
  }
  expect(eventCount(battle)).toBe(before);
  expect(allowed).toContain('0,1');
  expect(respawn(battle, slots(battle)[0]!, { q: 0, r: 1 })).toBeUndefined();
  expect(state(battle).units[spare]!.position).toEqual({ q: 0, r: 1 });
});

it.each([
  ['a BattleMech', ATLAS],
  ['a vehicle', TANK],
  ['a VTOL', VTOL],
  ['an aerospace fighter', FIGHTER],
  ['conventional infantry', PLATOON],
  ['battle armor', BATTLE_ARMOR],
  ['a ProtoMech', PROTOMECH],
  ['a small craft', SMALL_CRAFT],
])('takes away and brings back %s', async (_family, file) => {
  const battle = await open([file, LOCUST]);
  const [first] = slots(battle);
  expect(first!.spares).toHaveLength(3);

  expect(takeAway(battle, first!)).toBeUndefined();
  expect(respawn(battle, slots(battle)[0]!)).toBeUndefined();

  expect(state(battle).units[first!.spares[0]!]!.hasRetreated).toBeFalsy();
  expect(slots(battle)[0]!.unitId).toBe(first!.spares[0]);
});

/**
 * No catalog DropShip can be fielded (the `capital` family is for look-up), so
 * the waiting copy of a Locust is given a DropShip's type.
 */
function makeDropShip(battle: InteractiveSession, unitId: string): void {
  const held = battle as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const waiting = currentState.reinforcements![unitId]!;
  const edited = {
    ...currentState,
    reinforcements: {
      ...currentState.reinforcements,
      [unitId]: {
        ...waiting,
        unit: { ...waiting.unit, unitType: 'DropShip' },
      },
    },
  };
  stampFoldRevision(edited, events);
  held.session = { ...held.session, currentState: edited };
}

it('offers a DropShip only hexes with seven free ones', async () => {
  const battle = await open([ATLAS, LOCUST]);
  const [ship] = slots(battle);
  const locust = state(battle).units[`player-1-${LOCUST}`]!;
  takeAway(battle, ship!);
  makeDropShip(battle, ship!.spares[0]!);

  const hexes = spareHexes(battle, ship!.spares[0]!);

  expect(hexes.length).toBeGreaterThan(0);
  const touches = (at: IHexCoordinate) =>
    hexDistance(at, locust.position) <= 1 ||
    hexDistance(at, { q: 0, r: 0 }) > 7;
  expect(hexes.filter(touches)).toEqual([]);
});

it('gives a unit with C3 no spares and leaves the network alone', async () => {
  const battle = await open([C3_MECH, C3_MECH, LOCUST]);
  const [first, second, locust] = slots(battle);

  expect(first!.spares).toEqual([]);
  expect(second!.spares).toEqual([]);
  expect(locust!.spares).toHaveLength(3);
  const opening = battle.getSession().events[0]!.payload as IGameCreatedPayload;
  expect(
    opening.units.filter((unit) => unit.id.startsWith(first!.slot)),
  ).toHaveLength(1);
  destroy(battle, first!.unitId);
  expect(respawn(battle, first!)).toBe(
    'Crusader CRD-5K is linked by C3 and has no spares.',
  );
});

it('keeps a unit that was taken away, without ending the battle', async () => {
  const battle = await open([ATLAS, LOCUST]);
  const enemy = slots(battle).find(({ side }) => side === 'opponent')!;

  expect(takeAway(battle, enemy)).toBeUndefined();

  expect(
    slots(battle, new Set([enemy.slot])).find(
      ({ slot }) => slot === enemy.slot,
    )!.wanted,
  ).toBe(false);
  for (let turn = 0; turn < 2; turn++) runSpectatorTurn(battle);
  expect(state(battle).status).toBe(GameStatus.Active);
  expect(lostUnit(battle.getSession(), NOBODY)).toBeUndefined();
});

it('records nothing to take away a unit that is already destroyed', async () => {
  const battle = await open([LOCUST]);
  const [locust] = slots(battle);
  destroy(battle, locust!.unitId);
  const before = eventCount(battle);

  expect(takeAway(battle, locust!)).toBeUndefined();

  expect(eventCount(battle)).toBe(before);
  expect(slots(battle, new Set([locust!.slot]))[0]!.wanted).toBe(false);
});

it('does not want a unit that retreated', async () => {
  const battle = await open([LOCUST]);
  changeUnit(battle, slots(battle)[0]!.unitId, () => ({ hasRetreated: true }));

  expect(slots(battle)[0]!.wanted).toBe(false);
});

/** Plays the computer against itself until somebody is lost. */
function fightUntilALoss(battle: InteractiveSession, gone: Set<string>) {
  for (let turn = 0; turn < 40; turn++) {
    const lost = lostUnit(battle.getSession(), gone);
    if (lost) return lost;
    runSpectatorTurn(battle);
  }
  throw new Error('Nobody was lost in 40 turns');
}

it('replays to the live state, also after JSON', async () => {
  const battle = await open([ATLAS, LOCUST], [ATLAS, HUNCHBACK]);
  const gone = new Set<string>();
  const lost = fightUntilALoss(battle, gone);
  gone.add(lost);
  expect(
    respawn(battle, slots(battle).find(({ unitId }) => unitId === lost)!),
  ).toBeUndefined();
  const [other] = slots(battle).filter(({ unitId }) => unitId !== lost);
  takeAway(battle, other!);
  runSpectatorTurn(battle);
  runSpectatorTurn(battle);

  const { id, events } = battle.getSession();
  const unitsOf = (from: {
    units: Readonly<Record<string, IUnitGameState>>;
    reinforcements?: object;
  }) =>
    JSON.parse(
      JSON.stringify({
        units: from.units,
        reinforcements: from.reinforcements,
      }),
    );
  const live = unitsOf(state(battle));
  expect(
    events.filter((e) => e.type === GameEventType.UnitArrived),
  ).toHaveLength(1);
  expect(unitsOf(deriveState(id, events))).toEqual(live);
  expect(unitsOf(deriveState(id, JSON.parse(JSON.stringify(events))))).toEqual(
    live,
  );
});

it('opens four against four with its spares (time reported, not gated)', async () => {
  const four = [ATLAS, LOCUST, HUNCHBACK, CENTURION];
  const started = performance.now();
  const battle = await open(four, four);
  process.stdout.write(
    `4 against 4 with spares opened in ${Math.round(performance.now() - started)} ms\n`,
  );

  expect(waiting(battle)).toHaveLength(24);
});

it('leaves a unit alone while it rides in another', async () => {
  const battle = await open([ATLAS, PLATOON]);
  const { slot } = slotOf(battle, pick(PLATOON).designation);
  putAboard(battle, slot, slotOf(battle, pick(ATLAS).designation).slot);
  const before = eventCount(battle);

  const place = slots(battle).find((each) => each.slot === slot)!;
  expect(place).toMatchObject({ unitId: slot, wanted: true });
  expect(takeAway(battle, place)).toMatch(/ is aboard another unit\.$/);
  expect(respawn(battle, place)).toMatch(/ is still in the battle\.$/);
  expect(eventCount(battle)).toBe(before);
});
