import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createUnitRetreatedEvent } from '@/utils/gameplay/gameEvents';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { deriveState } from '@/utils/gameplay/gameState';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexDistance, hexEquals } from '@/utils/gameplay/hexMath';

import { arrivalHexes, chooseArrivalHex } from '../arrivalHex';
import { bringReinforcements } from '../reinforcements';

const RADIUS = 6;
const GRID = createHexGrid({ radius: RADIUS });

const unit = (
  id: string,
  side: GameSide,
  arrivesOnTurn?: number,
): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: `${id}-pilot`,
  gunnery: 4,
  piloting: 5,
  ...(arrivesOnTurn && { arrivesOnTurn }),
});

/** Two of the first side and one of the other come on turn 2, one on turn 3. */
const battle = (ships: readonly string[] = []): IGameSession =>
  startGame(
    createGameSession(
      {
        mapRadius: RADIUS,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        unit('here', GameSide.Player),
        unit('late', GameSide.Player, 2),
        unit('later', GameSide.Player, 2),
        unit('last', GameSide.Player, 3),
        unit('foe', GameSide.Opponent),
        unit('foe-late', GameSide.Opponent, 2),
      ].map((each) =>
        ships.includes(each.id)
          ? { ...each, unitType: UnitType.DROPSHIP }
          : each,
      ),
    ),
    GameSide.Player,
  );

const send = (
  session: IGameSession,
  unitId: string,
  hex: IHexCoordinate | null,
) => chooseArrivalHex(session, GRID, unitId, hex);
const at = (session: IGameSession, id: string) =>
  session.currentState.units[id]?.position;
const orders = ({ events }: IGameSession) =>
  events
    .filter(({ type }) => type === GameEventType.ArrivalHexChosen)
    .map(({ payload }) => payload);
/** The next turn comes, and with it whoever is due. */
const arrive = (session: IGameSession) => {
  const turn = session.currentState.turn + 1;
  return bringReinforcements(
    appendEvent(session, {
      ...createEventBase(
        session.id,
        session.events.length,
        GameEventType.TurnStarted,
        turn,
        GamePhase.Initiative,
      ),
      payload: { _type: 'turn_started' },
    }),
    GRID,
  );
};
const RULE = arrive(battle());

describe('the hex a reinforcement is sent to', () => {
  it('is where the unit arrives; the others keep the rule', () => {
    const hex = { q: 1, r: 4 };
    const session = arrive(send(battle(), 'late', hex));
    expect(at(session, 'late')).toEqual(hex);
    expect(Object.keys(session.currentState.reinforcements!)).toEqual(['last']);
    expect(at(session, 'later')).toEqual(at(RULE, 'late'));
    expect(at(session, 'foe-late')).toEqual(at(RULE, 'foe-late'));
    const replayed = deriveState(session.id, session.events);
    expect(replayed.units).toEqual(session.currentState.units);
    expect(replayed.reinforcements).toEqual(
      session.currentState.reinforcements,
    );
  });

  it('lies in the three rows at the own edge', () => {
    const rows = (id: string) =>
      Array.from(
        new Set(arrivalHexes(battle(), GRID, id).map(({ r }) => r)),
      ).toSorted((a, b) => a - b);
    expect(rows('late')).toEqual([4, 5, 6]);
    expect(rows('foe-late')).toEqual([-6, -5, -4]);
    for (const [id, hex] of [
      ['late', { q: 0, r: 3 }],
      ['late', { q: 0, r: -5 }],
      ['late', { q: 9, r: 5 }],
      ['here', { q: 0, r: 5 }],
      ['nobody', { q: 0, r: 5 }],
    ] as const) {
      const before = battle();
      expect(send(before, id, hex)).toBe(before);
    }
  });

  it('goes to one unit of a side only', () => {
    const hex = { q: 0, r: 5 };
    const first = send(battle(), 'late', hex);
    expect(send(first, 'later', hex)).toBe(first);
    const freed = send(first, 'late', null);
    expect(freed.currentState.reinforcements?.late).not.toHaveProperty('hex');
    expect(send(freed, 'later', hex)).not.toBe(freed);
  });

  it('is accepted although somebody stands there, and the rule steps in', () => {
    // The first to come stands in the middle of the edge.
    const met = RULE;
    const hex = at(met, 'late')!;
    expect(
      arrivalHexes(met, GRID, 'last').some((may) => hexEquals(may, hex)),
    ).toBe(true);
    const session = arrive(send(met, 'last', hex));
    expect(at(session, 'last')).toEqual(at(arrive(met), 'last'));
    expect(at(session, 'last')).not.toEqual(hex);
    expect(orders(session)).toEqual([
      { unitId: 'last', hex },
      { unitId: 'last', hex: null, taken: true },
    ]);
    // Others see the arrival, so it says nothing of the choice.
    const arrival = session.events.find(
      ({ type, actorId }) =>
        type === GameEventType.UnitArrived && actorId === 'last',
    )!;
    expect(Object.keys(arrival.payload).toSorted()).toEqual([
      'facing',
      'position',
      'turn',
      'unitId',
    ]);
  });

  it('is free again once the unit in it has retreated', () => {
    const hex = at(RULE, 'late')!;
    const { id, events, currentState } = RULE;
    const left = appendEvent(
      RULE,
      createUnitRetreatedEvent(
        id,
        events.length,
        currentState.turn,
        GamePhase.Movement,
        'late',
        'south',
      ),
    );
    expect(at(left, 'late')).toEqual(hex);
    const session = arrive(send(left, 'last', hex));
    expect(at(session, 'last')).toEqual(hex);
    expect(orders(session)).toEqual([{ unitId: 'last', hex }]);
  });

  it('is not one of the seven under a DropShip on the board', () => {
    const middle = { q: 0, r: 5 };
    const landed = arrive(send(battle(['late']), 'late', middle));
    expect(at(landed, 'late')).toEqual(middle);
    const session = arrive(send(landed, 'last', { q: 1, r: 4 }));
    expect(orders(session).at(-1)).toEqual({
      unitId: 'last',
      hex: null,
      taken: true,
    });
  });

  it('leaves the seven hexes promised to a DropShip alone', () => {
    const middle = { q: 0, r: 5 };
    const ordered = send(battle(['late', 'last']), 'late', middle);
    const nearest = (id: string) =>
      Math.min(
        ...arrivalHexes(ordered, GRID, id).map((hex) =>
          hexDistance(hex, middle),
        ),
      );
    expect(nearest('later')).toBe(2);
    expect(nearest('last')).toBe(3);
  });
});
