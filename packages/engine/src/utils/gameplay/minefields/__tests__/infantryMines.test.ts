/** Platoons and squads in mined hexes, played and simulated. */
import type {
  IDamageAppliedPayload,
  IGameEvent,
  IRepresentedMinefieldState,
} from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { applyMovementMinefieldEffects } from '@/simulation/runner/phases/movementMines';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';

const FOOT = 'infantry/foot-platoon-rifle';
const HOVER = 'infantry/clan-mechanized-hover-point-er-laser-advanced';
const SQUAD = 'battlearmor/Achileus Light Battle Armor [David](Sqd4)';
const SYLPH = 'battlearmor/Sylph Battle Armor (Sqd4)';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

const FIELD: IRepresentedMinefieldState = {
  type: 'conventional',
  damagePerLeg: 0,
  density: 10,
};

interface IMinedSetting {
  readonly field?: IRepresentedMinefieldState;
  readonly abilities?: readonly string[];
  /** How far off the enemy stands; at 1 it stands on the mines. */
  readonly distance?: number;
}

/** The infantry has a field one hex ahead of it, in the Movement phase. */
function minedBattle(unit: string, setting: IMinedSetting = {}) {
  const { field = FIELD, abilities = [], distance = 6 } = setting;
  const scout = catalogBattle(unit, distance);
  const start =
    scout.session.getSession().currentState.units[scout.attacker.id].position;
  const mined = { q: start.q, r: start.r - 1 };
  const battle = catalogBattle(unit, distance, undefined, [], {
    minefields: { [`${mined.q},${mined.r}`]: field },
    abilities: { attacker: abilities },
  });
  const state = () => battle.session.getSession().currentState;
  while (state().phase !== GamePhase.Movement) battle.session.advancePhase();
  const walkIn = (dice: readonly number[]) => {
    const from = battle.session.getSession().events.length;
    battle.load(dice);
    battle.session.applyMovement(
      'attacker',
      mined,
      state().units.attacker.facing,
      MovementType.Walk,
    );
    expect(state().units.attacker.position).toEqual(mined);
    return battle.session.getSession().events.slice(from);
  };
  const simulateIn = (dice: readonly number[]) => {
    const queue = [...dice];
    const events: IGameEvent[] = [];
    applyMovementMinefieldEffects({
      currentState: state(),
      events,
      gameId: battle.session.getSession().id,
      grid: battle.session.getGrid(),
      unitId: 'attacker',
      steps: [
        {
          kind: 'forward',
          index: 0,
          from: state().units.attacker.position,
          to: mined,
        },
      ],
      d6Roller: () => queue.shift() ?? 3,
    });
    return events;
  };
  return { battle, state, mined, walkIn, simulateIn };
}

const damageTo = (events: readonly IGameEvent[], unitId: string) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload)
    .filter((payload) => payload.unitId === unitId)
    .map(({ damage }) => damage);

/** Whether the unit sets the field off with this roll. */
const trips = (
  unit: string,
  roll: readonly number[],
  setting?: IMinedSetting,
) => damageTo(minedBattle(unit, setting).walkIn(roll), 'attacker').length > 0;

describe('infantry in a minefield', () => {
  // TWGameManager.java:8152-8161, and doubled in the open.
  it('loses troopers to blows of five', () => {
    const played = minedBattle(FOOT);
    const events = played.walkIn([6, 6]);
    expect(damageTo(events, 'attacker')).toEqual([10, 10]);
    const { id, events: log } = played.battle.session.getSession();
    expect(deriveState(id, log).units).toEqual(played.state().units);
    expect(damageTo(minedBattle(FOOT).simulateIn([6, 6]), 'attacker')).toEqual([
      10, 10,
    ]);
  });

  // TWGameManager.java:8138-8146: half the strength in inferno missiles, each
  // three troopers of a platoon whatever its ground (:7752-7778).
  it('loses three troopers of a platoon to each missile of an inferno field', () => {
    const field = { ...FIELD, type: 'inferno' } as const;
    const played = minedBattle(FOOT, { field });
    expect(damageTo(played.walkIn([6, 6]), 'attacker')).toEqual([15]);
    const { id, events: log } = played.battle.session.getSession();
    expect(deriveState(id, log).units).toEqual(played.state().units);
    expect(
      damageTo(minedBattle(FOOT, { field }).simulateIn([6, 6]), 'attacker'),
    ).toEqual([15]);
  });

  // Every third missile of the turn is a trooper of a squad (:7733-7751).
  it('loses a trooper of a squad to every third missile', () => {
    const field = { ...FIELD, type: 'inferno', density: 15 } as const;
    const played = minedBattle(SQUAD, { field });
    expect(played.walkIn([6, 6, 1, 2]).map(({ type }) => type)).toEqual(
      expect.arrayContaining([GameEventType.TrooperKilled]),
    );
    const { attacker } = played.state().units;
    expect(attacker.structure).toMatchObject({ trooper_1: 0, trooper_2: 0 });
    // The seventh missile counts towards the next three this turn.
    expect(attacker.pendingExternalHeat).toBe(7);
    const { id, events: log } = played.battle.session.getSession();
    expect(deriveState(id, log).units).toEqual(played.state().units);
  });

  // TWGameManager.java:8082-8101: 9, +1 for infantry, +1 for a comm implant.
  it('sets it off on 10, or 11 with a comm implant', () => {
    expect(trips(FOOT, [6, 3])).toBe(false);
    expect(trips(FOOT, [6, 4])).toBe(true);
    expect(trips(SQUAD, [6, 3])).toBe(false);
    expect(trips(SQUAD, [6, 4])).toBe(true);
    const wired = { abilities: ['comm_implant'] };
    expect(trips(FOOT, [6, 4], wired)).toBe(false);
    expect(trips(FOOT, [6, 5], wired)).toBe(true);
  });

  it('skims over it in hovercraft on all but 12', () => {
    expect(trips(HOVER, [6, 5])).toBe(false);
    expect(trips(HOVER, [6, 6])).toBe(true);
  });

  it('flies over it', () => {
    expect(trips(FOOT, [6, 6], { abilities: ['pl_flight'] })).toBe(false);
  });

  // TWGameManager.java:7961-7964 asks for the elevation, not the motion.
  it('sets it off once a flying squad has landed', () => {
    expect(trips(SYLPH, [6, 6])).toBe(false);
    const landed = minedBattle(SYLPH);
    landed.battle.session.applyRuntimeMovementState('attacker', {
      source: 'altitude_control_action',
      vehicleAltitude: 0,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
    expect(damageTo(landed.walkIn([6, 6]), 'attacker').length).toBeGreaterThan(
      0,
    );
  });

  // TWDamageManager.java:2739-2825.
  it('takes the enemy in the hex along with suicide implants', () => {
    const back = (abilities: readonly string[]) =>
      damageTo(
        minedBattle(FOOT, { distance: 1, abilities }).walkIn([6, 6]),
        'target',
      );
    expect(back([])).toEqual([]);
    // Ten dead twice: 6 damage each.
    expect(back(['suicide_implants'])).toEqual([6, 6]);
  });

  // TWGameManager.java:8712-8780.
  it("is hit when a 'Mech beside it sets a vibrabomb off", () => {
    const scout = catalogBattle(LOCUST, 2, FOOT);
    const { units } = scout.session.getSession().currentState;
    const { q, r } = units.target.position;
    const battle = catalogBattle(LOCUST, 2, FOOT, [], {
      minefields: {
        [`${q},${r}`]: {
          type: 'vibrabomb',
          damagePerLeg: 0,
          density: 10,
          setting: 10,
        },
      },
    });
    const state = () => battle.session.getSession().currentState;
    while (state().phase !== GamePhase.Movement) battle.session.advancePhase();
    const from = battle.session.getSession().events.length;
    const { position, facing } = state().units.attacker;
    battle.session.applyMovement(
      'attacker',
      { q: position.q, r: position.r - 1 },
      facing,
      MovementType.Walk,
    );
    expect(
      damageTo(battle.session.getSession().events.slice(from), 'target'),
    ).toEqual([10, 10]);
  });
});
