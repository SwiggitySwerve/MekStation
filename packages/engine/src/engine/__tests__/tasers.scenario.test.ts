/**
 * Tasers and Electric Discharge armor (MegaMek 48fcb2f64, MekTaserHandler.java,
 * BATaserHandler.java, TWGameManager.java:13292-13370, Entity.java:8236-8260).
 */
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameSession,
  type IUnitShockedPayload,
} from '@/types/gameplay';
import { weaponTargetBlockedReason } from '@/utils/gameplay/attackLegality';
import { empInterferenceHeat } from '@/utils/gameplay/empInterference';
import { deriveState } from '@/utils/gameplay/gameState';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { calculatePSRModifiers } from '@/utils/gameplay/pilotingSkillRolls';
import { PSRTrigger } from '@/utils/gameplay/pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';
import { shockInterferenceHeat, shockWorth } from '@/utils/gameplay/tasers';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const AQUAGLADIUS = 'battlemechs/4-clan-invasion/standard/Aquagladius AQS-3';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PHALANX = 'battlearmor/Phalanx Battle Armor (B)(Sqd4)';
const TANK = 'vehicles/Manticore Heavy Tank';
const VTOL = 'vehicles/Balac Strike VTOL';
const BASILISK = 'protomechs/Basilisk ProtoMech (Quad)';
const PLATOON = 'infantry/foot-platoon-rifle';

const unit = ({ session }: ICatalogBattle, id: 'attacker' | 'target') =>
  session.getSession().currentState.units[id];
const shocks = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.UnitShocked)
    .map(({ payload }) => payload as IUnitShockedPayload);
const taserOf = ({ attacker }: ICatalogBattle, index = 0) =>
  attacker.weapons.filter(({ name }) => /taser/i.test(name))[index].id;
/** The attack hits on boxcars; `dice` follow. */
const zap = (battle: ICatalogBattle, dice: readonly number[]) =>
  battle.fire([taserOf(battle)], [6, 6, ...dice]).events;
const replays = ({ session }: ICatalogBattle) => {
  const { id, events, currentState } = session.getSession();
  const folded = deriveState(id, JSON.parse(JSON.stringify(events)));
  expect(folded.units).toEqual(currentState.units);
};

describe("a 'Mech taser", () => {
  it.each([
    [ATLAS, [5, 6], { effect: 'shutdown', turns: 3 }],
    [ATLAS, [5, 5], { effect: 'interference', turns: 3, penalty: 2 }],
    [TANK, [4, 4], { effect: 'shutdown', turns: 4 }],
    [TANK, [3, 4], { effect: 'interference', turns: 4, penalty: 2 }],
    [BASILISK, [4, 4], { effect: 'shutdown', turns: 4 }],
    [PLATOON, [6, 6], { effect: 'none' }],
  ])('at %s, rolling %j', (target, dice, shock) => {
    const battle = catalogBattle(AQUAGLADIUS, 1, target);
    const events = zap(battle, dice);
    expect(shocks(events)).toEqual([
      expect.objectContaining({
        unitId: 'target',
        source: 'mech-taser',
        roll: dice[0] + dice[1],
        ...shock,
      }),
    ]);
    // It still does its point of damage.
    expect(
      events.find(({ type }) => type === GameEventType.AttackResolved)?.payload,
    ).toMatchObject({ hit: true });
    expect(unit(battle, 'target').shutdown ?? false).toBe(
      shock.effect === 'shutdown',
    );
    replays(battle);
  });

  it('takes a trooper of a squad, armor and all, whatever it rolls', () => {
    const battle = catalogBattle(AQUAGLADIUS, 1, PHALANX);
    // The taser's roll, then the trooper.
    const events = zap(battle, [1, 1, 3]);
    expect(shocks(events)).toEqual([
      expect.objectContaining({
        effect: 'trooper-lost',
        location: 'trooper_3',
      }),
    ]);
    expect(unit(battle, 'target').structure.trooper_3).toBe(0);
    expect(
      Object.values(unit(battle, 'target').structure).filter((n) => n > 0),
    ).toHaveLength(3);
    replays(battle);
  });

  it('adds 2 to the shots and piloting rolls and 5 heat, for three turns', () => {
    const battle = catalogBattle(AQUAGLADIUS, 1);
    zap(battle, [1, 1]);
    const held = () => {
      const state = unit(battle, 'target');
      return {
        turns: state.shock?.interferenceTurns ?? 0,
        heat: shockInterferenceHeat(state),
        piloting: calculatePSRModifiers({
          psr: {
            entityId: 'target',
            reason: 'Kicked',
            additionalModifier: 0,
            triggerSource: PSRTrigger.Kicked,
          },
          componentDamage: state.componentDamage!,
          pilotWounds: 0,
          ...buildPsrUnitModifierInputs(state, { kind: 'none' } as never),
        }).reduce((sum, { value }) => sum + value, 0),
      };
    };
    expect(held()).toEqual({ turns: 3, heat: 5, piloting: 2 });
    battle.nextWeaponPhase();
    expect(held()).toEqual({ turns: 2, heat: 5, piloting: 2 });
    battle.nextWeaponPhase();
    battle.nextWeaponPhase();
    expect(held()).toEqual({ turns: 0, heat: 0, piloting: 0 });
    expect(empInterferenceHeat(unit(battle, 'target'))).toBe(0);
    replays(battle);
  });

  it("holds a 'Mech's reactor down for three turns, then it starts up", () => {
    const battle = catalogBattle(AQUAGLADIUS, 1);
    zap(battle, [6, 6]);
    for (const left of [2, 1, 0]) {
      battle.nextWeaponPhase();
      expect(unit(battle, 'target').shutdown).toBe(true);
      expect(unit(battle, 'target').shock?.shutdownTurns ?? 0).toBe(left);
    }
    battle.nextWeaponPhase();
    expect(unit(battle, 'target').shutdown).toBe(false);
    replays(battle);
  });
});

describe('a battle armor taser', () => {
  it.each([
    [ATLAS, [6, 6], { effect: 'shutdown', turns: 3 }],
    [ATLAS, [5, 6], { effect: 'interference', turns: 3, penalty: 1 }],
    [TANK, [5, 6], { effect: 'shutdown', turns: 3 }],
    [TANK, [5, 5], { effect: 'interference', turns: 3, penalty: 1 }],
    [PHALANX, [4, 4], { effect: 'none' }],
    [PHALANX, [4, 5], { effect: 'trooper-lost' }],
  ])('at %s, rolling %j', (target, dice, shock) => {
    const battle = catalogBattle(PHALANX, 1, target);
    // The second pair is the feedback on the squad: a 7 is enough.
    const events = zap(battle, [...dice, 3, 4]);
    expect(shocks(events)).toEqual([
      expect.objectContaining({ unitId: 'target', ...shock }),
      expect.objectContaining({
        unitId: 'attacker',
        effect: 'feedback',
        roll: 7,
        turns: 3,
      }),
    ]);
    expect(unit(battle, 'attacker').shock?.feedbackTurns).toBe(3);
    replays(battle);
  });

  it('costs the trooper who fired it on a 6 or less', () => {
    const battle = catalogBattle(PHALANX, 1);
    const { events } = battle.fire([taserOf(battle, 1)], [6, 6, 1, 1, 3, 3]);
    expect(shocks(events)[1]).toMatchObject({
      unitId: 'attacker',
      effect: 'trooper-lost',
      location: 'trooper_2',
      roll: 6,
    });
    expect(unit(battle, 'attacker').structure.trooper_2).toBe(0);
    replays(battle);
  });

  it.each([
    [ATLAS, 7, [3, 4], true],
    [TANK, 8, [3, 4], false],
    [TANK, 8, [4, 4], true],
  ] as const)('start-up of %s needs a %i', (target, needed, dice, success) => {
    const battle = catalogBattle(PHALANX, 1, target);
    // Everything after the taser rolls is a 3: too little to start up.
    zap(battle, [6, 6, 3, 4]);
    expect(unit(battle, 'target').shutdown).toBe(true);
    battle.nextWeaponPhase();
    expect(unit(battle, 'target').shutdown).toBe(true);
    battle.session.advancePhase();
    while (battle.session.getState().phase !== GamePhase.Heat)
      battle.session.advancePhase();
    const from = battle.session.getSession().events.length;
    battle.load([...dice, ...dice]);
    battle.session.advancePhase();
    expect(
      battle.session
        .getSession()
        .events.slice(from)
        .filter(({ type }) => type === GameEventType.StartupAttempt)
        .map(({ payload }) => payload),
    ).toContainEqual(
      expect.objectContaining({
        unitId: 'target',
        targetNumber: needed,
        roll: dice[0] + dice[1],
        success,
      }),
    );
    expect(unit(battle, 'target').shutdown).toBe(!success);
    if (success)
      expect(unit(battle, 'target').shock?.shutdownTurns ?? 0).toBe(0);
    replays(battle);
  });
});

describe('Electric Discharge armor in a frenzy', () => {
  /** The hex with the building, which neither walks to. */
  const HOUSE = { q: 4, r: 0 };
  const frenzy = (target: string, dice: readonly number[], cf?: number) => {
    const battle = catalogBattle(BASILISK, 0, target, [], {
      buildings: cf ? [{ ...HOUSE, cf }] : [],
    });
    const { session } = battle;
    if (cf) {
      const held = session as unknown as { session: IGameSession };
      const { currentState, events } = held.session;
      const { attacker, target: struck } = currentState.units;
      const inside = {
        ...currentState,
        units: {
          attacker: { ...attacker, position: HOUSE },
          target: { ...struck, position: HOUSE },
        },
      };
      stampFoldRevision(inside, events);
      held.session = { ...held.session, currentState: inside };
    }
    session.advancePhase();
    if (session.getActiveUnitId() === 'target')
      session.passActivation('target');
    session.applyPhysicalAttack('attacker', 'target', 'frenzy');
    battle.load(dice);
    const from = session.getSession().events.length;
    session.advancePhase();
    // The log does not tell how the two came into the building.
    if (!cf) replays(battle);
    return { battle, events: session.getSession().events.slice(from) };
  };

  it("shocks a 'Mech, two less on the dice", () => {
    const { events } = frenzy(ATLAS, [6, 6, 3]);
    expect(shocks(events)).toEqual([
      expect.objectContaining({
        unitId: 'target',
        source: 'discharge-armor',
        effect: 'interference',
        penalty: 2,
        turns: 3,
        modifier: -2,
      }),
    ]);
  });

  it('takes a trooper of the squad it struck, not of its own side', () => {
    const { events, battle } = frenzy(PHALANX, [6, 6, 3]);
    expect(shocks(events)).toEqual([
      expect.objectContaining({ unitId: 'target', effect: 'trooper-lost' }),
    ]);
    expect(unit(battle, 'attacker').destroyed).toBe(false);
  });

  it.each([
    [90, 0],
    [10, 1],
  ])('through a building of factor %i', (cf, shocked) => {
    const { events, battle } = frenzy(TANK, [6, 6, 3], cf);
    expect(unit(battle, 'target').position).toEqual(HOUSE);
    expect(
      events.find(({ type }) => type === GameEventType.PhysicalAttackResolved)
        ?.payload,
    ).toMatchObject({ hit: true });
    const damaged = events.filter(
      ({ type, payload }) =>
        type === GameEventType.DamageApplied &&
        (payload as { unitId: string }).unitId === 'target',
    );
    expect([shocks(events).length, Math.min(1, damaged.length)]).toEqual([
      shocked,
      shocked,
    ]);
  });

  it('does a point more to a platoon', () => {
    const { events } = frenzy(PLATOON, [6, 6, 3]);
    expect(
      events.find(({ type }) => type === GameEventType.PhysicalAttackResolved)
        ?.payload,
    ).toMatchObject({ damage: 7 });
  });
});

describe('what a taser may be fired at', () => {
  it('holds the tasers of a squad to one target a turn', () => {
    const shotAt = (secondTarget: string) => {
      const { session, attacker } = catalogBattle(PHALANX, 1, ATLAS, [], {
        foe: TANK,
      });
      const [first, second] = attacker.weapons
        .filter(({ name }) => /taser/i.test(name))
        .map(({ id }) => id);
      const held = session as unknown as { session: IGameSession };
      const { currentState, events } = held.session;
      const { units } = currentState;
      // The second enemy stands in the first one's hex.
      const beside = {
        ...currentState,
        units: {
          ...units,
          foe: { ...units.foe, position: units.target.position },
        },
      };
      stampFoldRevision(beside, events);
      held.session = { ...held.session, currentState: beside };
      const from = events.length;
      try {
        session.applyVolley('attacker', [
          { targetId: 'target', weaponIds: [first], modesByWeaponId: {} },
          { targetId: secondTarget, weaponIds: [second], modesByWeaponId: {} },
        ]);
      } catch (error) {
        return String(error);
      }
      return JSON.stringify(session.getSession().events.slice(from));
    };
    const refusal = 'The tasers of a squad fire at one target a turn';
    expect(shotAt('foe')).toContain(refusal);
    expect(shotAt('target')).not.toContain(refusal);
  });

  it('refuses a unit in the air', () => {
    const battle = catalogBattle(AQUAGLADIUS, 1, VTOL);
    const target = unit(battle, 'target');
    const weapon = { weaponId: taserOf(battle) };
    const at = (altitude: number) =>
      ({
        ...target,
        combatState: {
          kind: 'vehicle',
          state: { ...(target.combatState!.state as object), altitude },
        },
      }) as typeof target;
    expect(weaponTargetBlockedReason(at(2), weapon)).toBe(
      'Tasers cannot target airborne units',
    );
    expect(weaponTargetBlockedReason(at(0), weapon)).toBeUndefined();
  });
});

it('the computer counts the shock beside the damage, but not twice', () => {
  const { weapons } = catalogBattle(AQUAGLADIUS, 1).attacker;
  const taser = weapons.find(({ name }) => /taser/i.test(name))!;
  const mech = { tonnage: 100 };
  expect(shockWorth(taser, mech)).toBeGreaterThan(6);
  expect(shockWorth(taser, { tonnage: 135 })).toBe(0);
  expect(shockWorth(taser, { ...mech, shock: { shutdownTurns: 2 } })).toBe(0);
  const gun = { id: 'medium-laser', name: 'Medium Laser' };
  expect(shockWorth(gun, mech)).toBe(0);
});

it('a unit that is shut down still fires what it declared', () => {
  const battle = catalogBattle(AQUAGLADIUS, 1);
  const gun = battle.target.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  )!;
  const { session } = battle;
  session.applyAttack('attacker', 'target', [taserOf(battle)]);
  session.applyAttack('target', 'attacker', [gun.id]);
  const from = session.getSession().events.length;
  battle.load([6, 6, 6, 6]);
  session.advancePhase();
  const events = session.getSession().events.slice(from);
  expect(unit(battle, 'target').shutdown).toBe(true);
  expect(
    events
      .filter(({ type }) => type === GameEventType.AttackResolved)
      .map(({ payload }) => (payload as { attackerId: string }).attackerId),
  ).toEqual(['attacker', 'target']);
});
