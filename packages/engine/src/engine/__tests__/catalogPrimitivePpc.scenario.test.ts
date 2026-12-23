/** The primitive prototype PPC makes 15 heat (ISPPCPrimitive.java:64, MegaMek
 * 48fcb2f64a1b), not a PPC's 10. */
import { getWeaponData } from '../adapters/CompendiumAdapter.weaponData';
import { catalogBattle } from './catalogBattle';

it.each(['Banshee BNC-1E', 'Griffin GRF-1A', 'Mackie MSK-5S', 'Mackie MSK-6S'])(
  '%s carries it into a battle',
  (name) => {
    const { attacker } = catalogBattle(
      `battlemechs/1-age-of-war/standard/${name}`,
      8,
    );
    const guns = attacker.weapons.filter((w) => w.name.endsWith('PPC'));
    expect(guns.map(({ heat, damage }) => ({ heat, damage }))).toEqual([
      { heat: 15, damage: 10 },
    ]);
  },
);

it.each([
  ['srt2-os', 4],
  ['srt2-ios', 4],
  ['srmt1os', 2],
  ['hag20', 20],
  ['hag30', 30],
  ['hag40', 40],
])('%s deals its full damage of %i', (id, damage) => {
  expect(getWeaponData(id)?.damage).toBe(damage);
});
