import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
/**
 * A move ordered to end prone or hull down, met by a fall or a mine on its way
 * (MegaMek 48fcb2f64 MovePathHandler.java:4095-4110, :5089-5128).
 */
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { deriveState } from '@/utils/gameplay/gameState';

import type { IApplyMovementOrder } from '../InteractiveSession.actions.movement';

import { catalogBattle, type ICatalogBattleSetting } from './catalogBattle';
import { swarm } from './swarmBattle.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';

const PRONE = { goProneAttempt: true } as const;
const HULL_DOWN = { hullDownEntryAttempt: true } as const;

function battle(file: string, setting: ICatalogBattleSetting = {}) {
  const fought = catalogBattle(file, 8, undefined, [], setting);
  const { session } = fought;
  while (session.getSession().currentState.phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  const unit = () => session.getSession().currentState.units.attacker;
  /** Move `hexes` straight ahead; the dice are read by the checks on the way. */
  const order = (
    hexes: number,
    type: MovementType,
    orders: IApplyMovementOrder = {},
    dice: readonly number[] = [],
  ) => {
    fought.load(dice);
    const { position, facing } = unit();
    const to = { q: position.q, r: position.r - hexes };
    session.applyMovement(
      'attacker',
      to,
      facing,
      type,
      undefined,
      undefined,
      orders,
    );
  };
  return { session, unit, order };
}

const start = battle(ATLAS).unit().position;
const hostStart = catalogBattle(SQUAD, 0).session.getSession().currentState
  .units.target.position;
// The swarmed 'Mech faces the other way.
const hostAhead = (hexes: number) => ({
  q: hostStart.q,
  r: hostStart.r + hexes,
});
const ahead = (hexes: number) => ({ q: start.q, r: start.r - hexes });

const rubble = (hex: number): ICatalogBattleSetting => ({
  terrain: [
    { ...ahead(hex), features: [{ type: TerrainType.Rubble, level: 1 }] },
  ],
});

const mined = (hex: number): ICatalogBattleSetting => ({
  minefields: {
    [`${ahead(hex).q},${ahead(hex).r}`]: {
      type: 'conventional',
      damagePerLeg: 6,
      source: 'scenario',
    },
  },
});

function rebuildsTheSame({ session }: ReturnType<typeof battle>): void {
  const { id, events, currentState } = session.getSession();
  expect(deriveState(id, events).units).toEqual(currentState.units);
}

describe('a fall on the way costs the MP of the hexes only', () => {
  // A Locust pays 2 MP to enter rubble from a clear hex.
  it.each([
    ['no posture order', {}],
    ['Go Prone', PRONE],
    ['Hull Down', HULL_DOWN],
  ] as const)('with %s', (_name, orders) => {
    const fought = battle(LOCUST, rubble(1));
    fought.order(1, MovementType.Walk, orders, [1, 1]);

    expect(fought.unit()).toMatchObject({ prone: true });
    expect(fought.unit().hullDown).toBeFalsy();
    expect(fought.unit().movingOnAfterFall).toMatchObject({ mpSpent: 2 });
    rebuildsTheSame(fought);
  });

  // Atlas walk 3, run 5: a clear hex and a rubble hex are 3 MP. With nothing
  // left to pay the order stays a run (`movement/kindReached.ts`).
  it.each([
    ['no posture order', {}, MovementType.Run],
    ['Go Prone', PRONE, MovementType.Walk],
    ['Hull Down', HULL_DOWN, MovementType.Walk],
  ] as const)('leaves the MP to stand, with %s', (_name, orders, counted) => {
    const fought = battle(ATLAS, rubble(2));
    fought.order(2, MovementType.Run, orders, [1, 1]);

    expect(fought.unit().movingOnAfterFall).toMatchObject({ mpSpent: 3 });
    expect(fought.unit().movementThisTurn).toBe(counted);

    fought.session.attemptStandUp('attacker');
    expect(
      fought.session
        .getSession()
        .events.some(({ type }) => type === GameEventType.UnitStood),
    ).toBe(true);
  });
});

describe('a mine on the way does not cancel the drop', () => {
  // Three hexes are the Atlas's whole walk, and the drop is its fourth MP of
  // five. The drop is one more step, so even a mine in the last hex is met on
  // the way (MovePathHandler.java:4105).
  it.each([
    ['first', 1],
    ['middle', 2],
    ['last', 3],
  ] as const)(
    'with the mine in the %s hex it ends prone, with all the MP used',
    (_name, hex) => {
      const fought = battle(ATLAS, mined(hex));
      fought.order(3, MovementType.Run, PRONE, Array(12).fill(6));

      expect(fought.unit()).toMatchObject({
        position: ahead(3),
        prone: true,
        movementThisTurn: MovementType.Run,
      });
      expect(fought.unit().movingOnAfterFall?.mpSpent).toBe(4);
      fought.session.applyMovement(
        'attacker',
        fought.unit().position,
        fought.unit().facing,
        MovementType.Stationary,
      );
      expect(fought.unit().prone).toBe(true);
      rebuildsTheSame(fought);
    },
  );

  // Two hexes and the drop or the hull down leave one or two of the five.
  it.each([
    ['no further step', {}, undefined],
    ['Go Prone', PRONE, 3],
    ['Hull Down', HULL_DOWN, 4],
  ] as const)(
    'a mine in the last hex, with %s, leaves the MP to use',
    (_name, orders, mpSpent) => {
      const fought = battle(ATLAS, mined(2));
      fought.order(2, MovementType.Run, orders, Array(12).fill(6));

      expect(fought.unit().movingOnAfterFall?.mpSpent).toBe(mpSpent);
      rebuildsTheSame(fought);
    },
  );

  it.each([
    ['first', 1],
    ['middle', 2],
    ['last', 3],
  ] as const)(
    'with the mine in the %s hex, a swarmed host rolls to shake the squad off',
    (_name, hex) => {
      const at = hostAhead(hex);
      const swarmed = swarm(
        catalogBattle(SQUAD, 0, undefined, [], {
          minefields: {
            [`${at.q},${at.r}`]: {
              type: 'conventional',
              damagePerLeg: 6,
              source: 'scenario',
            },
          },
        }),
      );
      const { session } = swarmed;
      const log = () => session.getSession();
      const host = () => log().currentState.units.target;
      while (log().currentState.phase !== GamePhase.Movement) {
        session.advancePhase();
      }
      // The mine goes off; every later die is a 3.
      swarmed.load([6, 6]);
      session.applyMovement(
        'target',
        hostAhead(3),
        host().facing,
        MovementType.Run,
        undefined,
        undefined,
        PRONE,
      );
      if (host().movingOnAfterFall) {
        session.applyMovement(
          'target',
          host().position,
          host().facing,
          MovementType.Stationary,
        );
      }
      session.advancePhase();

      expect(host().position).toEqual(hostAhead(3));
      expect(
        log().events.find(({ type }) => type === GameEventType.SwarmDismounted)
          ?.payload,
      ).toMatchObject({ cause: 'host_fell' });
    },
  );

  // Java rolls at the drop, so standing up again does not take the roll away.
  it('rolls before the host can stand up again, and only once', () => {
    const at = hostAhead(1);
    const swarmed = swarm(
      catalogBattle(SQUAD, 0, undefined, [], {
        minefields: {
          [`${at.q},${at.r}`]: {
            type: 'conventional',
            damagePerLeg: 6,
            source: 'scenario',
          },
        },
      }),
    );
    const { session } = swarmed;
    const log = () => session.getSession();
    const host = () => log().currentState.units.target;
    while (log().currentState.phase !== GamePhase.Movement) {
      session.advancePhase();
    }
    // The mine goes off; every later die is a 3.
    swarmed.load([6, 6]);
    session.applyMovement(
      'target',
      hostAhead(2),
      host().facing,
      MovementType.Run,
      undefined,
      undefined,
      PRONE,
    );
    session.attemptStandUp('target');
    session.advancePhase();

    const types = log().events.map(({ type }) => type);
    expect(types).toContain(GameEventType.UnitStood);
    expect(types.indexOf(GameEventType.SwarmDismounted)).toBeGreaterThan(-1);
    expect(types.indexOf(GameEventType.SwarmDismounted)).toBeLessThan(
      types.indexOf(GameEventType.UnitStood),
    );
    expect(
      log().events.filter(({ type }) => type === GameEventType.UnitFell),
    ).toHaveLength(1);
  });
});
