/**
 * Shots at vehicles, fired in a player's battle between units of the catalog
 * (MegaMek 48fcb2f64a1b Tank.java, TWDamageManager.java).
 */
import type { IDamageAppliedPayload, IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Front armor 2, structure 5: a medium laser reaches the structure. */
const THIN = 'vehicles/BattleMech Recovery Vehicle';
const TWO_TURRETS = 'vehicles/Vidar Heavy Defense Tank';
const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';
/** Attack roll 12. */
const HIT = [6, 6];

/**
 * One medium laser of the Atlas at the front of a vehicle three hexes away.
 * `dice` start with the location; a later single die takes two draws and
 * keeps the first. Every die after them is a 3.
 */
function shootAt(target: string, dice: readonly number[]) {
  const battle = catalogBattle(ATLAS, 3, target);
  const laser = battle.attacker.weapons.find((w) =>
    /medium laser/i.test(w.name),
  );
  if (!laser) throw new Error('No medium laser');
  const { events } = battle.fire([laser.id], [...HIT, ...dice]);
  return { ...battle, events };
}

const damaged = (events: readonly IGameEvent[]) =>
  events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => (event.payload as IDamageAppliedPayload).location);

const criticals = (events: readonly IGameEvent[]) =>
  events
    .filter((event) => event.type === GameEventType.CriticalHitResolved)
    .map(({ payload }) => (payload as { effect?: string }).effect);

describe('a shot at the front of a tank', () => {
  it.each([
    [3, [1, 2], 'Front'],
    [4, [2, 2], 'Front'],
    [5, [2, 3], 'Right'],
    [8, [4, 4], 'Front'],
    [9, [4, 5], 'Left'],
    [10, [5, 5], 'Turret'],
  ])('lands on roll %i at %s in the %s', (_roll, dice, location) => {
    expect(damaged(shootAt(DEMOLISHER, dice).events)).toEqual([location]);
  });

  it('strikes the turret critically on a 12', () => {
    // Critical roll 4 + 5 locks the turret.
    const { events } = shootAt(DEMOLISHER, [6, 6, 4, 3, 5, 3]);
    expect(damaged(events)).toEqual(['Turret']);
    expect(criticals(events)).toEqual(['turret_locked']);
  });

  it.each([
    [5, 'Turret 2'],
    [6, 'Turret'],
  ])('picks one of two turrets on a %i', (die, turret) => {
    expect(damaged(shootAt(TWO_TURRETS, [5, 5, die, 3]).events)).toEqual([
      turret,
    ]);
  });

  it('rolls a critical for the 2 and another for the structure', () => {
    // Both critical rolls are 3 + 3; the second finds the driver hit already.
    expect(criticals(shootAt(THIN, [1, 1]).events)).toEqual([
      'driver_hit',
      'crew_stunned',
    ]);
  });
});
