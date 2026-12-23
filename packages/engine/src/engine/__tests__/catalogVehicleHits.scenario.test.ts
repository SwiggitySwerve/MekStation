/**
 * Shots at vehicles, fired in a player's battle between units of the catalog
 * (MegaMek 48fcb2f64a1b Tank.java, TWDamageManager.java).
 */
import type {
  IAttackDeclaredPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IMotiveDamagedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import {
  catalogBattle,
  type CatalogUnitFile,
  readCatalogUnit,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Front armor 2, structure 5: a medium laser reaches the structure. */
const THIN = 'vehicles/BattleMech Recovery Vehicle';
const TWO_TURRETS = 'vehicles/Vidar Heavy Defense Tank';
const ARMORED_MOTIVE = 'vehicles/Bellona Hover Tank (XL)';
const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';
/** Attack roll 12. */
const HIT = [6, 6];

/**
 * One medium laser of the Atlas at the front of a vehicle three hexes away.
 * `dice` start with the location; a later single die takes two draws and
 * keeps the first. Every die after them is a 3.
 */
function shootAt(target: string | CatalogUnitFile, dice: readonly number[]) {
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

describe('a 12 on the critical table of the side', () => {
  it.each([
    ['ICE', ['fuel_tank'], true],
    ['FUEL_CELL', ['fuel_tank'], true],
    ['FISSION', ['fuel_tank'], true],
    ['FUSION', ['engine_hit'], false],
    ['NONE', [], false],
  ])('with a %s engine: %j', (type, hits, lost) => {
    const tank = readCatalogUnit(THIN);
    // Location 5, no motive damage, then the critical roll.
    const { events, session } = shootAt(
      { ...tank, engine: { type, rating: 250 } },
      [2, 3, 1, 3, 1, 3, 6, 3, 6, 3],
    );
    expect(criticals(events)).toEqual(hits);
    expect(session.getSession().currentState.units.target.destroyed).toBe(lost);
  });
});

const HIT_FRONT_AND_TRACKS = [1, 2];
const motive = (events: readonly IGameEvent[]) =>
  events
    .filter((event) => event.type === GameEventType.MotiveDamaged)
    .map(({ payload }) => (payload as IMotiveDamagedPayload).severity);

/** The turn after a laser hit the tracks with these two motive dice. */
function turnAfterMotiveRoll(target: string, [first, second]: number[]) {
  const battle = shootAt(target, [
    ...HIT_FRONT_AND_TRACKS,
    first,
    3,
    second,
    3,
  ]);
  return { ...battle, mp: battle.session.getMovementCapability('target') };
}

describe('motive damage', () => {
  it('needs no hole in the armor, only the location roll', () => {
    expect(motive(shootAt(DEMOLISHER, HIT_FRONT_AND_TRACKS).events)).toEqual([
      'minor',
    ]);
    // A 7 hits the front and reaches the structure, but not the tracks.
    expect(motive(shootAt(THIN, [3, 4]).events)).toEqual([]);
  });

  it.each([
    ['minor', [3, 3], 3, 5],
    ['moderate', [4, 4], 2, 3],
    ['immobilized', [6, 6], 0, 0],
  ])('%s leaves the Demolisher %i/%i MP', (severity, dice, cruise, flank) => {
    const { events, mp } = turnAfterMotiveRoll(DEMOLISHER, dice as number[]);
    expect(motive(events)).toEqual([severity]);
    expect(mp).toMatchObject({ walkMP: cruise, runMP: flank });
  });

  it('makes an immobilized tank an easier target', () => {
    const { attacker, session, nextWeaponPhase } = turnAfterMotiveRoll(
      DEMOLISHER,
      [6, 6],
    );
    nextWeaponPhase();
    const laser = attacker.weapons.find((w) => /medium laser/i.test(w.name))!;
    session.applyAttack('attacker', 'target', [laser.id]);
    const declared = session
      .getSession()
      .events.findLast((event) => event.type === GameEventType.AttackDeclared);
    expect(
      (declared?.payload as IAttackDeclaredPayload).modifiers,
    ).toContainEqual(expect.objectContaining({ value: -4 }));
  });

  it('is softened by an armored motive system', () => {
    // Hovercraft add 3 and the armored system takes off 2: 4 + 1 does nothing.
    const { events } = turnAfterMotiveRoll(ARMORED_MOTIVE, [2, 2]);
    expect(motive(events)).toEqual(['none']);
  });
});
