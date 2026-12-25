/**
 * Active probes look for hidden mines at the end of the movement phase, against
 * MegaMek 48fcb2f64 ServerHelper.java:228-306 and Minefield.java:297-301.
 */
import type {
  IGameEvent,
  IGameState,
  IHex,
  IMinefieldChangedPayload,
  IMovementInterruptedPayload,
  IRepresentedMinefieldState,
} from '@/types/gameplay';

import { playerMinefieldEvents } from '@/lib/battle-session/hiddenMinefields';
import { COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatMovementBaselineSchemaPack';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';
import { searchRunnerMines } from '@/simulation/runner/phases/runnerUnitFall';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { deriveState } from '@/utils/gameplay/gameState';
import { declaredMovementHeatForUnit } from '@/utils/gameplay/movement/declaredHeat';

import { catalogBattle } from './catalogBattle';
import { reach } from './catalogQuirks.test-helpers';

/** A Beagle probe reaches four hexes. */
const RAVEN = 'battlemechs/3-succession-wars/advanced/Raven RVN-3L';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
const FIELD: IRepresentedMinefieldState = {
  type: 'conventional',
  damagePerLeg: 0,
  density: 10,
  hidden: true,
  source: 'scenario',
};

const found = (events: readonly IGameEvent[]) =>
  events.filter(
    ({ type, payload }) =>
      type === GameEventType.MinefieldChanged &&
      (payload as IMinefieldChangedPayload).reason === 'detection',
  );

/** A battle in its movement phase, a hidden field `ahead` hexes from the unit. */
function mined(unit: string, ahead: number, rules: readonly string[] = []) {
  const scout = catalogBattle(unit, 12, LOCUST);
  const at = scout.session.getSession().currentState.units.attacker.position;
  const key = `${at.q},${at.r - ahead}`;
  const battle = catalogBattle(unit, 12, LOCUST, rules, {
    minefields: { [key]: FIELD },
  });
  reach(battle, GamePhase.Movement);
  /** Ends the phase with this 2d6 for the search; says what was found. */
  const search = (dice: readonly number[]) => {
    battle.load(dice);
    reach(battle, GamePhase.WeaponAttack);
    const { events, currentState } = battle.session.getSession();
    return { events, currentState, hits: found(events) };
  };
  return { battle, at, key, search };
}

describe('an active probe and a hidden minefield', () => {
  it('finds the field on 10, for its own side', () => {
    const { key, search } = mined(RAVEN, 4);
    const { events, currentState, hits } = search([5, 5]);

    expect(hits).toHaveLength(1);
    expect(currentState.minefields?.[key]).toEqual({
      ...FIELD,
      detectedBySides: [GameSide.Player],
    });
    expect(deriveState('battle', events).minefields).toEqual(
      currentState.minefields,
    );
  });

  it('gives the field to the finder with the event, and not to the enemy', () => {
    const { key, search } = mined(RAVEN, 4);
    const { events } = search([5, 5]);
    const known = (audience: GameSide) =>
      playerMinefieldEvents(events, {
        audience,
        sides: [GameSide.Player, GameSide.Opponent],
      });
    const fieldIn = (log: readonly IGameEvent[]) =>
      deriveState('battle', log).minefields?.[key];

    const finder = known(GameSide.Player);
    expect(fieldIn(finder)?.detectedBySides).toEqual([GameSide.Player]);
    expect(fieldIn(finder.slice(0, 2))).toBeUndefined();
    const enemy = known(GameSide.Opponent);
    expect(fieldIn(enemy)).toBeUndefined();
    expect(enemy).toHaveLength(events.length - 1);
  });

  it('misses it on 9', () => {
    const { key, search } = mined(RAVEN, 4);
    const { currentState, hits } = search([5, 4]);

    expect(hits).toHaveLength(0);
    expect(currentState.minefields?.[key]?.hidden).toBe(true);
  });

  it.each([
    ['out of its reach', RAVEN, 5],
    ['under the unit itself', RAVEN, 0],
    ['without a probe', LOCUST, 2],
  ])('does not find a field %s on 12', (_name, unit, ahead) => {
    const { search } = mined(unit, ahead);
    expect(search([6, 6]).hits).toHaveLength(0);
  });

  it('finds a field it passes only with the advanced probe rule', () => {
    const passBy = (rules: readonly string[]) => {
      // Three hexes behind: in reach of the first hex entered, not of the last.
      const { battle, at, search } = mined(RAVEN, -3, rules);
      // Rolled on the way with the rule, at the end of the phase without it.
      battle.load([5, 5]);
      battle.session.applyMovement(
        'attacker',
        { q: at.q, r: at.r - 4 },
        Facing.North,
        MovementType.Walk,
      );
      return search([5, 5]).hits.length;
    };
    expect(passBy([])).toBe(0);
    expect(passBy(['probes_see_through_woods'])).toBe(1);
  });
});

// MovePathHandler.java:4025-4047 and :1888: the loop walks a copy of the path,
// so a find stops nobody; the unit gets another turn.
describe('a field found on the way', () => {
  const walk = (
    dice: readonly number[],
    rules = ['probes_see_through_woods'],
  ) => {
    const { battle, at, key } = mined(RAVEN, -3, rules);
    const to = { q: at.q, r: at.r - 4 };
    battle.load(dice);
    battle.session.applyMovement(
      'attacker',
      to,
      Facing.North,
      MovementType.Walk,
    );
    const { events, currentState } = battle.session.getSession();
    return { battle, to, key, events, currentState };
  };

  it('lets the unit finish its route and act again', () => {
    const { battle, to, key, events, currentState } = walk([5, 5]);

    expect(found(events)).toHaveLength(1);
    expect(currentState.minefields?.[key]?.detectedBySides).toEqual([
      GameSide.Player,
    ]);
    expect(currentState.units.attacker).toMatchObject({
      position: to,
      lockState: LockState.Planning,
      movingOnAfterFall: { mpSpent: 4, hexesMoved: 4, probe: true },
    });
    expect(deriveState('battle', events).units).toEqual(currentState.units);
    const stop = events.findLast(
      ({ type }) => type === GameEventType.MovementInterrupted,
    )!;
    expect(
      new ReplaySchemaRegistry({
        events: COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK,
      }).upcast(stop.type, 1, stop.payload).payload,
    ).toEqual(stop.payload);

    battle.session.applyMovement(
      'attacker',
      { q: to.q, r: to.r - 1 },
      Facing.North,
      MovementType.Walk,
    );
    expect(
      battle.session.getSession().currentState.units.attacker,
    ).toMatchObject({ hexesMovedThisTurn: 5, lockState: LockState.Locked });
  });

  it('stays the run a skid made of a sprint', () => {
    const { battle, at } = mined(RAVEN, -3, [
      'probes_see_through_woods',
      'tacops_sprint',
    ]);
    const hexes = battle.session.getGrid().hexes as Map<string, IHex>;
    for (const [key, hex] of hexes)
      hexes.set(key, { ...hex, terrain: TerrainType.Pavement });
    const from = battle.session.getSession().events.length;
    const { heat } = battle.session.getSession().currentState.units.attacker;
    // Finds the field from the first hex, then fails the roll where it turns.
    battle.load([5, 5, 1, 1]);
    battle.session.applyMovement(
      'attacker',
      { q: at.q + 1, r: at.r - 7 },
      Facing.Northeast,
      MovementType.Sprint,
    );

    const { events, currentState } = battle.session.getSession();
    expect(
      events
        .slice(from)
        .filter(({ type }) => type === GameEventType.MovementInterrupted)
        .map(({ payload }) => (payload as IMovementInterruptedPayload).cause),
    ).toEqual(['fall', 'skid', 'probe']);
    expect(currentState.units.attacker).toMatchObject({
      movementThisTurn: MovementType.Run,
      sprintedThisTurn: false,
      skiddedThisTurn: true,
      heat,
      lockState: LockState.Planning,
    });
    expect(declaredMovementHeatForUnit(events.slice(from), 'attacker')).toBe(2);
  });

  it('gives no further move when it finds nothing, and no second search', () => {
    const { battle, events, currentState } = walk([5, 4]);
    expect(found(events)).toHaveLength(0);
    expect(currentState.units.attacker.lockState).toBe(LockState.Locked);

    battle.load([6, 6]);
    reach(battle, GamePhase.WeaponAttack);
    expect(found(battle.session.getSession().events)).toHaveLength(0);
  });

  it('waits for the end of the phase without the advanced probe rule', () => {
    const { events, currentState } = walk([5, 5], []);
    expect(found(events)).toHaveLength(0);
    expect(currentState.units.attacker.lockState).toBe(LockState.Locked);
  });
});

describe('a probe in the simulator', () => {
  const simulate = (weather: Partial<IGameState>) => {
    const { currentState, events, id } = mined(
      RAVEN,
      4,
    ).battle.session.getSession();
    const written = [...events];
    const dice = [5, 5];
    searchRunnerMines(
      { ...currentState, ...weather },
      { events: written, gameId: id } as unknown as Parameters<
        typeof searchRunnerMines
      >[1],
      () => dice.shift() ?? 3,
    );
    return found(written).length;
  };

  it('finds hidden mines too, but not in electromagnetic interference', () => {
    expect(simulate({})).toBe(1);
    expect(simulate({ electromagneticInterference: true })).toBe(0);
  });

  it('looks again for a field only the other side has found', () => {
    const foundBy = (side: GameSide) => {
      const { currentState } = mined(RAVEN, 4).battle.session.getSession();
      const fields = Object.entries(currentState.minefields ?? {});
      return simulate({
        minefields: Object.fromEntries(
          fields.map(([key, field]) => [
            key,
            { ...field, detectedBySides: [side] },
          ]),
        ),
      });
    };
    expect(foundBy(GameSide.Player)).toBe(0);
    expect(foundBy(GameSide.Opponent)).toBe(1);
  });
});
