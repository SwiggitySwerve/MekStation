/** A knocked-out pilot can come to in the end phase of a later turn
 * (TWGameManager.java:19171-19222, MegaMek 48fcb2f64a1b). */
import type {
  IPilotHitPayload,
  IPilotWakeUpRolledPayload,
} from '@/types/gameplay';

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { rollPilotWakeUps } from '@/utils/gameplay/pilotWakeUp';

import { GameEngine } from '../GameEngine';
import { catalogBattle, pilot as pilotOf } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const HIT = [6, 6];
const HEAD = [6, 6];

/** The Atlas across the field loses its pilot to a laser in the head. */
function knockout() {
  const battle = catalogBattle(ATLAS, 3);
  const { session, attacker, target } = battle;
  const laser = attacker.weapons.find((w) => w.name === 'Medium Laser')!;
  const state = () => session.getSession().currentState;
  const headHit = (rest: readonly number[]) =>
    battle.fire([laser.id], [...HIT, ...HEAD, ...rest]);
  // Each die of the roll to stay awake is the first of a pair.
  headHit([1, 1, 1, 1]);
  return {
    battle,
    headHit,
    awake: () => state().units[target.id].pilotConscious,
    /** Finish the end phase of this turn with these dice. */
    endTurn(dice: readonly number[]) {
      while (state().phase !== GamePhase.End) session.advancePhase();
      const from = session.getSession().events.length;
      battle.load(dice);
      session.advancePhase();
      return session
        .getSession()
        .events.slice(from)
        .filter((e) => e.type === GameEventType.PilotWakeUpRolled)
        .map((e) => e.payload);
    },
    /** Whether the knocked-out pilot's 'Mech may fire. */
    fires() {
      const from = session.getSession().events.length;
      session.applyAttack(target.id, attacker.id, [laser.id]);
      return session
        .getSession()
        .events.slice(from)
        .some((e) => e.type === GameEventType.AttackDeclared);
    },
  };
}

it('stays out for the turn of the knockout, then comes to on a 3 and fires', () => {
  const pilot = knockout();
  expect(pilot.awake()).toBe(false);
  expect(pilot.endTurn([])).toEqual([]);
  expect(pilot.awake()).toBe(false);

  pilot.battle.nextWeaponPhase();
  expect(pilot.fires()).toBe(false);
  expect(pilot.endTurn([1, 2])).toEqual([
    { unitId: 'target', targetNumber: 3, roll: 3, awake: true },
  ]);
  expect(pilot.awake()).toBe(true);

  pilot.battle.nextWeaponPhase();
  expect(pilot.fires()).toBe(true);
});

it('stays out on a lower roll', () => {
  const pilot = knockout();
  pilot.endTurn([]);
  expect(pilot.endTurn([1, 1])).toEqual([
    { unitId: 'target', targetNumber: 3, roll: 2, awake: false },
  ]);
  expect(pilot.awake()).toBe(false);
});

it('makes no roll to stay awake when hit while out, and needs 5 afterwards', () => {
  const pilot = knockout();
  pilot.endTurn([]);
  pilot.battle.nextWeaponPhase();

  const { events } = pilot.headHit([]);
  const hit = events.find((e) => e.type === GameEventType.PilotHit)
    ?.payload as IPilotHitPayload;
  expect(hit).toMatchObject({
    totalWounds: 2,
    consciousnessCheckRequired: false,
  });
  expect(pilot.awake()).toBe(false);
  expect(pilot.endTurn([2, 3])).toEqual([
    { unitId: 'target', targetNumber: 5, roll: 5, awake: true },
  ]);
});

it('gives every knocked-out pilot a roll in a battle that plays itself', () => {
  const rolls: IPilotWakeUpRolledPayload[] = [];
  for (let seed = 18; seed <= 29; seed++) {
    const { attacker, target } = catalogBattle(ATLAS, 3);
    const { events } = new GameEngine({ seed, turnLimit: 12 }).runToCompletion(
      [attacker],
      [target],
      [
        pilotOf(attacker.id, GameSide.Player),
        pilotOf(target.id, GameSide.Opponent),
      ],
    );
    rolls.push(
      ...events
        .filter((e) => e.type === GameEventType.PilotWakeUpRolled)
        .map((e) => e.payload as IPilotWakeUpRolledPayload),
    );
  }
  expect(rolls.length).toBeGreaterThan(0);
  expect(rolls.every((r) => r.awake === r.roll >= r.targetNumber)).toBe(true);
});

it.each([
  ["a 'Mech", undefined, true],
  ['a ProtoMech', 'proto', true],
  ['a fighter', 'aero', true],
  ['a vehicle', 'vehicle', false],
  ['a platoon', 'platoon', false],
  ['battle armour', 'squad', false],
] as const)('for the crew of %s', (_, kind, rolls) => {
  const { units, turn } = knockout().battle.session.getSession().currentState;
  const unit = {
    ...units.target,
    ...(kind && { combatState: { kind } as typeof units.target.combatState }),
  };
  const [roll] = rollPilotWakeUps(unit, [], turn + 1, () => 3);
  expect(roll !== undefined).toBe(rolls);
});
