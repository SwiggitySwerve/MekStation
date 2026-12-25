/** Infantry that starts the battle inside a vehicle (MegaMek 48fcb2f64). */
import type {
  IGameConfig,
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
  IGameState,
  IGameUnit,
} from '@/types/gameplay';

import { redactNonOwnerGameCreatedUnit } from '@/lib/multiplayer/server/fogOfWarUnitRedaction';
import { SeededRandom } from '@/simulation/core';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { arrivalHexes } from '@/utils/gameplay/arrivalHex';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';
import { startCarriersFor } from '@/utils/gameplay/transport/startAboard';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

import { createLiveBattleEngine } from '../createLiveBattleEngine';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { gameUnitsWithAdaptedCombatSeeds } from '../InteractiveSession.setup';
import { adapted, pilot } from './catalogBattle';
import { expectReloads } from './expectReloads';

const APC = 'vehicles/Heavy Tracked APC';
const VTOL = 'vehicles/Karnov UR Transport';
const PLATOON = 'infantry/clan-foot-point-rifle';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const AWESOME = 'battlemechs/2-star-league/standard/Awesome AWS-8Q';

type Entry = readonly [file: string, unit?: Partial<IGameUnit>];
type Roster = Readonly<Record<string, Entry>>;

/** The units of a battle; an id that starts with `foe` is the other side's. */
function rosterOf(roster: Roster) {
  const units = Object.entries(roster).map(([id, [file, more]]) => {
    const side = id.startsWith('foe') ? GameSide.Opponent : GameSide.Player;
    return {
      built: adapted(file, side, id),
      entry: { ...pilot(id, side), ...more },
    };
  });
  const of = (wanted: GameSide) =>
    units.map(({ built }) => built).filter(({ side }) => side === wanted);
  return {
    player: of(GameSide.Player),
    opponent: of(GameSide.Opponent),
    entries: units.map(({ entry }) => entry),
  };
}

const seeded = (roster: Roster): readonly IGameUnit[] => {
  const { player, opponent, entries } = rosterOf(roster);
  return gameUnitsWithAdaptedCombatSeeds(entries, player, opponent);
};

const open = (roster: Roster, config: Partial<IGameConfig> = {}) =>
  createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
      ...config,
    },
    seeded(roster),
  );

const recorded = ({ events }: IGameSession): readonly IGameUnit[] =>
  (events[0].payload as IGameCreatedPayload).units;
const passengers = ({ currentState }: IGameSession): readonly string[] =>
  Object.keys(currentState.passengers ?? {});

const ABOARD: Roster = {
  apc: [APC],
  foe: [ATLAS],
  men: [PLATOON, { startAboard: 'apc' }],
};

describe('a platoon set to start in a vehicle', () => {
  it('is aboard from the opening on, which records its place', () => {
    const session = open(ABOARD);
    const { units, passengers: riders } = session.currentState;
    expect(Object.keys(units)).toEqual(['apc', 'foe']);
    expect(units.apc.passengersAboard).toBe(1);
    expect(riders?.men).toMatchObject({ carrierId: 'apc', room: 0 });
    const men = recorded(session).find(({ id }) => id === 'men');
    expect(men).not.toHaveProperty('startAboard');
    expect(men?.aboard).toEqual({
      carrierId: 'apc',
      room: 0,
      space: riders?.men.space,
    });
    expectReloads(session);
  });

  it('is aboard for the other side too, with everyone else in place', () => {
    const { id, events, currentState } = open(ABOARD);
    const payload = events[0].payload as IGameCreatedPayload;
    const told = deriveState(id, [
      {
        ...events[0],
        payload: {
          ...payload,
          units: payload.units.map(redactNonOwnerGameCreatedUnit),
        },
      },
    ]);
    const { apc } = currentState.units;
    expect(told.units.apc.position).toEqual(apc.position);
    expect(Object.keys(told.units)).toEqual(['apc', 'foe']);
    expect(Object.keys(told.passengers ?? {})).toEqual(['men']);
  });

  it('takes no place on the map from the others', () => {
    const places = (session: IGameSession) =>
      Object.fromEntries(
        Object.entries(session.currentState.units).map(
          ([id, { position, facing }]) => [id, { position, facing }],
        ),
      );
    const more: Roster = { tank: [APC], foe: [ATLAS] };
    const men = ABOARD.men;
    const { apc } = ABOARD;
    expect(places(open({ men, apc, ...more }))).toEqual(
      places(open({ apc, ...more })),
    );
  });

  const CAMPAIGN: Partial<IGameConfig> = {
    seed: 7,
    campaignId: 'campaign',
    houseRules: reviewHouseRules({ ...DEFAULT_HOUSE_RULES_DRAFT, revision: 1 })
      .recorded,
  };
  it.each<[string, Roster, Partial<IGameConfig>]>([
    [
      'with no room left',
      {
        ...ABOARD,
        second: [PLATOON, { startAboard: 'apc' }],
        more: [PLATOON, { startAboard: 'apc' }],
      },
      {},
    ],
    [
      'in a vehicle of the other side',
      {
        apc: [ATLAS],
        'foe-apc': [APC],
        men: [PLATOON, { startAboard: 'foe-apc' }],
      },
      {},
    ],
    ["in a 'Mech", { ...ABOARD, apc: [ATLAS] }, {}],
    ['in a VTOL', { ...ABOARD, apc: [VTOL] }, {}],
    [
      'without the vehicle',
      { ...ABOARD, men: [PLATOON, { startAboard: 'gone' }] },
      {},
    ],
    [
      'before a vehicle that comes later',
      { ...ABOARD, apc: [APC, { arrivesOnTurn: 3 }] },
      {},
    ],
    ['in a campaign battle', ABOARD, CAMPAIGN],
    ['in a contract battle', ABOARD, { ...CAMPAIGN, contractId: 'contract' }],
  ])('starts on the map %s', (_why, roster, config) => {
    const session = open(roster, config);
    const last = Object.keys(roster).findLast((id) => /^(men|more)$/.test(id))!;
    expect(session.currentState.units[last]).toBeDefined();
    expect(passengers(session)).not.toContain(last);
    expect(recorded(session).every((unit) => !('startAboard' in unit))).toBe(
      true,
    );
    expectReloads(session);
  });
});

it('offers a unit only the vehicles that the battle will take it in', () => {
  const units = seeded({
    ...ABOARD,
    second: [PLATOON, { startAboard: 'apc' }],
    spare: [APC],
    vtol: [VTOL],
    next: [PLATOON],
  });
  // Two platoons fill an APC, and they keep their places.
  expect(startCarriersFor(units, 'next')).toEqual(['spare']);
  expect(startCarriersFor(units, 'men')).toEqual(['apc', 'spare']);
  expect(startCarriersFor(units, 'spare')).toEqual([]);
});

it('counts in the strength its side opens with, as on the map', () => {
  const options = {
    turnLimit: 8,
    optionalRules: [TURN_LIMIT_BY_DAMAGE],
  };
  const points = (roster: Roster) =>
    open(roster, options).currentState.pointsAtOpening;
  const onFoot = points({ ...ABOARD, men: [PLATOON] });
  expect(onFoot?.men).toBeGreaterThan(0);
  expect(points(ABOARD)).toEqual(onFoot);
});

describe('a vehicle lost on turn 1', () => {
  /** Three PPCs take the APC from the front; then this die for the platoon. */
  function lostOnTurnOne(escape: number): IGameSession {
    const { player, opponent, entries } = rosterOf({
      ...ABOARD,
      foe: [AWESOME],
    });
    const dice: number[] = [];
    const battle = new InteractiveSession(
      20,
      0,
      new SeededRandom(7),
      createMinimalGrid(20),
      player,
      opponent,
      entries,
      {},
      () => dice.shift() ?? 3,
      [],
      ['elimination'],
      7,
    );
    while (battle.getSession().currentState.phase !== GamePhase.WeaponAttack)
      battle.advancePhase();
    const ppcs = opponent[0].weapons.filter(({ name }) => /ppc/i.test(name));
    battle.applyAttack(
      'foe',
      'apc',
      ppcs.map(({ id }) => id),
    );
    const HIT_FRONT = [6, 6, 3, 4];
    dice.push(...ppcs.flatMap(() => HIT_FRONT), escape);
    battle.advancePhase();
    return battle.getSession();
  }
  const events = (session: IGameSession, type: GameEventType) =>
    session.events
      .filter((event) => event.type === type)
      .map(({ payload }) => payload);

  // Out on 1 to 4, as from any wreck (TWGameManager.java:24255-24258).
  it('lets those who started aboard out on 4 or less', () => {
    const session = lostOnTurnOne(4);
    const { units, passengers: left, turn } = session.currentState;
    expect(turn).toBe(1);
    expect(units.apc.destroyed).toBe(true);
    expect(events(session, GameEventType.UnitGotOff)).toEqual([
      expect.objectContaining({ unitId: 'men', escapeRoll: 4 }),
    ]);
    expect(units.men).toMatchObject({
      destroyed: false,
      position: units.apc.position,
    });
    expect(left).toBeUndefined();
    expectReloads(session);
  });

  it('takes them with it on 5 or more', () => {
    const session = lostOnTurnOne(5);
    const { units, passengers: left, turn } = session.currentState;
    expect(turn).toBe(1);
    expect(events(session, GameEventType.UnitGotOff)).toEqual([]);
    expect(events(session, GameEventType.UnitDestroyed)).toEqual([
      expect.objectContaining({ unitId: 'apc' }),
      expect.objectContaining({ unitId: 'men' }),
    ]);
    expect(units.men.destroyed).toBe(true);
    expect(left).toBeUndefined();
    expectReloads(session);
  });
});

/** Two computer sides fight it out. */
function fight(roster: Roster) {
  const { player, opponent, entries } = rosterOf(roster);
  return createLiveBattleEngine({
    mapRadius: 8,
    turnLimit: 8,
    seed: 7,
  }).runToCompletion(player, opponent, entries);
}

const stateAfter = (
  { id, events }: IGameSession,
  { sequence }: IGameEvent,
): IGameState => deriveState(id, events.slice(0, sequence + 1));

describe('the computer', () => {
  it('lets them out when an enemy comes within their reach', () => {
    const session = fight(ABOARD);
    const out = session.events.find(
      ({ type }) => type === GameEventType.UnitGotOff,
    )!;
    expect(out).toBeDefined();
    const { units } = stateAfter(session, out);
    // The rifles of the platoon reach three hexes.
    expect(
      hexDistance(units.men.position, units.foe.position),
    ).toBeLessThanOrEqual(3);
    expectReloads(session);
  });

  it('brings them with a vehicle that comes later', () => {
    const late = {
      arrivesOnTurn: 2,
      crewFatigue: { points: 9, fromArrival: true as const },
    };
    const roster: Roster = {
      here: [ATLAS],
      foe: [ATLAS],
      apc: [APC, late],
      men: [PLATOON, { ...late, startAboard: 'apc' }],
    };
    const waiting = startGame(open(roster), GameSide.Player);
    const { currentState } = waiting;
    expect(currentState.passengers).toBeUndefined();
    expect(Object.keys(currentState.reinforcements ?? {})).toEqual([
      'apc',
      'men',
    ]);
    const grid = createHexGrid({ radius: 8 });
    // Only the vehicle has a hex to choose.
    const choices = (id: string) => arrivalHexes(waiting, grid, id).length;
    expect(choices('apc')).toBeGreaterThan(0);
    expect(choices('men')).toBe(0);

    const session = fight(roster);
    const arrivals = session.events.filter(
      ({ type }) => type === GameEventType.UnitArrived,
    );
    expect(arrivals.map(({ payload }) => payload)).toEqual([
      expect.objectContaining({ unitId: 'apc' }),
    ]);
    const came = stateAfter(session, arrivals[0]);
    expect(came.passengers?.men.carrierId).toBe('apc');
    expect(came.units.apc.passengersAboard).toBe(1);
    // Both begin to tire when they come.
    expect(came.units.apc.crewFatigue?.round).toBe(0);
    expect(came.passengers?.men.unit.crewFatigue?.round).toBe(0);
    expect(came.reinforcements).toBeUndefined();
    expectReloads(session);
  });
});
