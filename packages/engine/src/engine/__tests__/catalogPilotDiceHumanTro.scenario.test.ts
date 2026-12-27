/**
 * Human TRO: +1 on the roll for the number of critical hits against the chosen
 * kind of unit, for weapon attacks. MegaMek 48fcb2f64a1b,
 * TWDamageManager.java:2931-2943. The bonus reads the attacker of the hit,
 * which only weapon hits carry (WeaponHandler.java:2039): a punch or a kick
 * gets none.
 */
import type { IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';
import { scriptedShot } from './catalogSupport.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Front armor 2, structure 5: a medium laser reaches the structure. */
const THIN = 'vehicles/BattleMech Recovery Vehicle';
const HIT = [6, 6];

const humanTro = (designatedUnitType: string) => ({
  abilities: ['human_tro'],
  designatedUnitType,
});

const criticals = (events: readonly IGameEvent[]) =>
  events.filter((event) => event.type === GameEventType.CriticalHitResolved)
    .length;

function laserShot(target: string, pilot: object) {
  const battle = catalogBattle(ATLAS, 3, target, [], {
    attackerPilot: pilot,
  });
  const laser = battle.attacker.weapons.find((w) =>
    /medium laser/i.test(w.name),
  );
  if (!laser) throw new Error('No medium laser');
  return { battle, laser };
}

/** One medium laser in a player's battle; `dice` start with the location. */
function fired(target: string, dice: readonly number[], pilot: object) {
  const { battle, laser } = laserShot(target, pilot);
  return criticals(battle.fire([laser.id], [...HIT, ...dice]).events);
}

/** The same shot in the simulator; a single die is a single draw. */
function simulated(target: string, dice: readonly number[], pilot: object) {
  const { battle, laser } = laserShot(target, pilot);
  return criticals(scriptedShot(battle, laser.id, [...HIT, ...dice]).events);
}

describe('Human TRO against a Mek', () => {
  // A 2 on the location table: through-armor criticals, rolled as 4 + 3.
  it.each([
    ['a player battle', () => [1, 1, 4, 1, 3, 1], fired],
    ['the simulator', () => [1, 1, 4, 3], simulated],
  ])('turns a 7 into a critical in %s', (_name, dice, shoot) => {
    expect(shoot(ATLAS, dice(), {})).toBe(0);
    expect(shoot(ATLAS, dice(), humanTro('mek'))).toBe(1);
    expect(shoot(ATLAS, dice(), humanTro('vehicle'))).toBe(0);
  });
});

describe('Human TRO against a vehicle', () => {
  // Front hit that reaches the structure; the critical roll is 2 + 3.
  it.each([
    ['a player battle', () => [3, 4, 2, 1, 3, 1], fired],
    ['the simulator', () => [3, 4, 2, 3], simulated],
  ])('turns a 5 into a critical in %s', (_name, dice, shoot) => {
    expect(shoot(THIN, dice(), {})).toBe(0);
    expect(shoot(THIN, dice(), humanTro('vehicle'))).toBe(1);
    expect(shoot(THIN, dice(), humanTro('mek'))).toBe(0);
  });
});
