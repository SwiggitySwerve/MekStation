/**
 * Active probes look for hidden mines at the end of the movement phase, against
 * MegaMek 48fcb2f64 ServerHelper.java:228-306 and Minefield.java:297-301.
 */
import type {
  IGameEvent,
  IGameState,
  IMinefieldChangedPayload,
  IRepresentedMinefieldState,
} from '@/types/gameplay';

import { playerMinefieldEvents } from '@/lib/battle-session/hiddenMinefields';
import { searchRunnerMines } from '@/simulation/runner/phases/runnerUnitFall';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';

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
