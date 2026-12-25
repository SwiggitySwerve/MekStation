/**
 * Platoons in bad air: what a hit does to them there, and who may fight
 * without any (MegaMek 48fcb2f64 TWDamageManager.java:2453-2551,
 * ConvInfantry.java:1204).
 */
import type { IEnvironmentalConditions } from '@/types/gameplay';

import { dislodgeByFall } from '@/utils/gameplay/battlearmor/swarmDislodge';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { averageSmallUnitDamage } from '@/utils/gameplay/smallUnitFire';

import { airDoom } from '../adapters/CompendiumAdapter.air';
import { catalogBattle, readCatalogUnit } from './catalogBattle';
import { expectReloads } from './expectReloads';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SUITED = 'infantry/foot-platoon-laser-xct';

const battle = (conditions: Partial<IEnvironmentalConditions>) =>
  catalogBattle(ATLAS, 3, SUITED, [], {
    conditions: createEnvironmentalConditions(conditions),
  });

/** Damage before the platoon's armor, and the dice the hit took. */
function laserHit(conditions: Partial<IEnvironmentalConditions>) {
  const fought = battle(conditions);
  const before = fought.session.getSession().currentState.units.target;
  if (before.combatState?.kind !== 'platoon') throw new Error('no platoon');
  const laser = fought.attacker.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  )!;
  // The shot hits; every die after it is a 5.
  const { diceDrawn } = fought.fire([laser.id], [6, 6, 5, 5, 5, 5]);
  expectReloads(fought.session.getSession());
  const after = fought.session.getSession().currentState.units.target;
  return {
    lost: before.structure.platoon! - after.structure.platoon!,
    divisor: before.combatState.state.damageDivisor,
    diceDrawn,
  };
}

it('a laser kills more of a platoon in bad air', () => {
  const plain = laserHit({});
  // One point, doubled in the open.
  const lost = (points: number) => Math.ceil(points / plain.divisor);
  expect(plain.lost).toBe(lost(2));

  for (const taint of ['tainted', 'toxic'] as const) {
    expect(laserHit({ taint, taintKind: 'poison' }).lost).toBe(lost(4));
    const burned = laserHit({ taint, taintKind: 'caustic' });
    expect(burned.lost).toBe(lost(2 + 5));
    // The die is the first of a pair.
    expect(burned.diceDrawn).toBe(plain.diceDrawn + 2);
  }
  expect(laserHit({ atmosphere: 'vacuum' }).lost).toBe(lost(4));
  expect(
    laserHit({ atmosphere: 'trace', taint: 'toxic', taintKind: 'poison' }).lost,
  ).toBe(lost(8));
});

it('a battle begun before the kind was recorded goes on as it was', () => {
  expect(laserHit({ taint: 'toxic' })).toEqual(laserHit({}));
});

it('a hit announces what it does in this air', () => {
  const shown = (conditions: Partial<IEnvironmentalConditions>) => {
    const { session, attacker } = battle(conditions);
    const { units } = session.getSession().currentState;
    const weapon = attacker.weapons.find(({ name }) =>
      /medium laser/i.test(name),
    )!;
    return averageSmallUnitDamage({
      attacker: units.attacker,
      target: units.target,
      weapon,
      facts: undefined,
      shotsFired: 1,
      distance: 3,
    } as unknown as Parameters<typeof averageSmallUnitDamage>[0])!;
  };
  expect(shown({ taint: 'tainted', taintKind: 'poison' })).toBeGreaterThan(
    shown({}),
  );
});

it('a platoon shaken off its host is hurt by the air as well', () => {
  const lost = (conditions: Partial<IEnvironmentalConditions>) => {
    const swarm = catalogBattle(SUITED, 0, ATLAS, [], {
      conditions: createEnvironmentalConditions(conditions),
    });
    swarm.session.applyPhysicalAttack('attacker', 'target', 'swarm');
    // An attack roll of 12; each die is the first of a pair.
    swarm.load([6, 3, 6, 3]);
    swarm.session.advancePhase();
    const attached = swarm.session.getSession();
    const fell = dislodgeByFall(attached, 'target', {
      // A fall of two points.
      d6Roller: () => 1,
      waterDepth: 0,
    });
    const men = ({ currentState }: typeof fell) =>
      currentState.units.attacker.structure.platoon!;
    return men(attached) - men(fell);
  };
  expect(lost({ taint: 'toxic', taintKind: 'poison' })).toBe(2 * lost({}));
});

it.each<[string, RegExp | undefined]>([
  ['infantry/foot-platoon-laser-xct', undefined],
  // Suits alone are enough: these are not trained for hostile planets.
  ['infantry/space-marine-com-guards-warship-fleet-marine', undefined],
  ['infantry/foot-platoon-rifle', /no space suits/],
])('%s without air', (file, why) => {
  const { vacuumDoom } = airDoom(readCatalogUnit(file));
  if (why) expect(vacuumDoom).toMatch(why);
  else expect(vacuumDoom).toBeUndefined();
});

it('suits do not help a platoon that flies', () => {
  const unit = readCatalogUnit(SUITED);
  expect(
    airDoom({ ...unit, motionType: 'VTOL' } as typeof unit).vacuumDoom,
  ).toMatch(/nothing to push against/);
});
