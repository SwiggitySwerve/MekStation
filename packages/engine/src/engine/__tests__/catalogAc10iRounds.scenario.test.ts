/**
 * The AC/10i has an ammunition type of its own: neither it nor the AC/10 fires
 * or values the other's rounds (MegaMek 48fcb2f64 AmmoType.java:174 and :15998,
 * ISAC10i.java:82, AmmoType.java:17147-17155).
 */
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** An Atlas with this gun and these bins where its AC/20 was. */
function atlas(gun: string, slot: string, ...bins: string[]) {
  const base = readCatalogUnit(ATLAS);
  return {
    ...base,
    equipment: [
      ...(base.equipment as { id: string }[]).filter(
        ({ id }) => id !== 'ac-20',
      ),
      { id: gun, location: 'RIGHT_TORSO' },
    ],
    criticalSlots: {
      ...base.criticalSlots,
      RIGHT_TORSO: [...Array<string>(7).fill(slot), ...bins],
    },
  };
}

it.each([
  ['ac-10i', 'ISAutocannon10i', 'IS Ammo AC/10i', 1],
  ['ac-10i', 'ISAutocannon10i', 'IS Ammo AC/10', 0],
  ['ac-10i', 'ISAutocannon10i', 'IS Precision Ammo AC/10', 0],
  ['ac-10', 'Autocannon/10', 'IS Ammo AC/10i', 0],
  ['ac-10', 'Autocannon/10', 'IS Ammo AC/10', 1],
])('an %s in %s slots spends %s: %i round', (gun, slot, bin, spent) => {
  const battle = catalogBattle(atlas(gun, slot, bin), 5);
  const weapon = battle.attacker.weapons.find(({ id }) =>
    id.includes(`-${gun}-`),
  )!;
  const rounds = () =>
    Object.values(
      battle.session.getSession().currentState.units.attacker.ammoState!,
    )
      .filter(({ binId }) => binId.startsWith('right_torso'))
      .reduce((sum, { remainingRounds }) => sum + remainingRounds, 0);
  const before = rounds();
  expect(before).toBeGreaterThan(0);
  battle.fire([weapon.id], [6, 6, 4, 4]);
  expect(before - rounds()).toBe(spent);
});

it('gives a ton of AC/10 rounds no Battle Value beside an AC/10i', () => {
  const value = (...bins: string[]) =>
    calculateUnitBV(atlas('ac-10i', 'ISAutocannon10i', ...bins));
  expect(value('IS Ammo AC/10i', 'IS Ammo AC/10')).toBe(
    value('IS Ammo AC/10i', 'IS Ammo AC/5'),
  );
});
