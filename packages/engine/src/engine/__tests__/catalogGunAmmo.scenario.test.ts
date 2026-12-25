/**
 * A gun draws on the ammunition that is its own: a primitive autocannon on
 * primitive rounds, a vehicle's Clan heavy machine gun on its machine gun bin,
 * a one-shot launcher on its one round.
 */
import { drawsFromBin, hasBinFor } from '@/utils/gameplay/ammoTracking/state';
import {
  isAmmoDependent,
  isEnergyWeapon,
} from '@/utils/gameplay/ammoTracking/weapons';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';

const MECHS = 'battlemechs';
const ORION = `${MECHS}/1-age-of-war/standard/Orion ON1-H`;
const PRIMITIVE_AC_10 = 'Primitive Prototype Autocannon/10';
const HAVOC = `${MECHS}/6-dark-age/advanced/Havoc HVC-P7`;

/** The rounds in every bin, and the weapon that drew on it. */
function fireOnce(file: string, weaponName: string, distance: number) {
  const battle = catalogBattle(file, distance);
  const weapon = battle.attacker.weapons.find(
    ({ name }) => name === weaponName,
  );
  if (!weapon) throw new Error(`${file} has no ${weaponName}`);
  const state = () =>
    battle.session.getSession().currentState.units[battle.attacker.id];
  const rounds = () =>
    Object.values(state().ammoState ?? {})
      .filter((bin) => drawsFromBin(weapon, bin))
      .reduce((sum, bin) => sum + bin.remainingRounds, 0);
  const before = rounds();
  const { events } = battle.fire([weapon.id], [6, 6]);
  return { before, after: rounds(), events, weapon, battle };
}

describe('a gun and its own ammunition', () => {
  it('feeds the Orion ON1-H primitive AC/10 from its two primitive bins', () => {
    // IS Ammo AC/10 Primitive holds 8 shots (AmmoType.java:13622-13636).
    const { before, after } = fireOnce(ORION, PRIMITIVE_AC_10, 6);
    expect([before, after]).toEqual([16, 15]);
  });

  it('does not feed a primitive AC/10 from ordinary AC/10 rounds', () => {
    const { attacker } = catalogBattle(ORION, 6);
    const gun = attacker.weapons.find(({ name }) => name === PRIMITIVE_AC_10);
    if (!gun) throw new Error(`no ${PRIMITIVE_AC_10}`);
    expect(drawsFromBin(gun, { weaponType: 'ac-10' })).toBe(false);
  });

  it('fires the Balac Clan heavy machine gun from its bin', () => {
    const { before, after } = fireOnce(
      'vehicles/Balac Strike VTOL (Hybrid)',
      'Heavy Machine Gun',
      1,
    );
    expect([before, after]).toEqual([50, 49]);
  });

  it('gives a one-shot SRM 2 one round, spent by firing it', () => {
    const { before, after, weapon, battle } = fireOnce(HAVOC, 'SRM 2', 3);
    expect([before, after]).toEqual([1, 0]);
    battle.nextWeaponPhase();
    const again = battle.fire([weapon.id], [6, 6]);
    expect(
      again.events.filter((event) => event.type === 'attack_resolved'),
    ).toEqual([]);
  });

  it('gives the Long Tom artillery piece its own rounds, not a cannon', () => {
    const { attacker, session } = catalogBattle(
      'vehicles/Mobile Long Tom Artillery LT-MOB-25',
      6,
    );
    expect(attacker.weapons.map(({ name, damage }) => [name, damage])).toEqual([
      ['Long Tom', 25],
      ...Array(4).fill(['Machine Gun', 2]),
    ]);
    const { ammoState } = session.getSession().currentState.units[attacker.id];
    const shells = Object.values(ammoState ?? {}).filter(
      (bin) => bin.weaponType === 'islongtomammo',
    );
    expect(shells.map((bin) => bin.remainingRounds)).toEqual([5, 5, 5, 5]);
    // 25 points a shell, should the bin explode (AmmoType.java:4175-4195).
    expect(
      attacker.ammoConstruction
        ?.filter((bin) => bin.weaponType === 'islongtomammo')
        .map((bin) => bin.damagePerRound),
    ).toEqual([25, 25, 25, 25]);
  });
});

/**
 * Every ammunition weapon with nothing to draw on, on a unit that carries
 * explosive ammunition no weapon takes. A coolant pod is no weapon's
 * ammunition and does not count.
 */
it('leaves no catalog gun without the ammunition its unit carries for it', () => {
  const starved: string[] = [];
  for (const family of ['battlemechs', 'vehicles', 'aerospace']) {
    for (const file of catalogUnitFiles(family)) {
      const unit = adaptUnitFromData(readCatalogUnit(file));
      const ammoState = unit.ammoState ?? {};
      const families = (weapon: (typeof unit.weapons)[number]) => [
        weapon.ammoWeaponType ?? weapon.name,
        ...(weapon.firingModes?.modes.flatMap((mode) =>
          mode.ammoWeaponType ? [mode.ammoWeaponType] : [],
        ) ?? []),
      ];
      const hungry = unit.weapons.filter(
        (weapon) =>
          (isAmmoDependent(weapon) || !isEnergyWeapon(weapon.name)) &&
          !hasBinFor(ammoState, families(weapon), weapon.id),
      );
      if (hungry.length === 0) continue;
      const unclaimed = Object.values(ammoState).some(
        (bin) =>
          bin.isExplosive &&
          !bin.weaponType.startsWith('coolant-pod') &&
          !unit.weapons.some((weapon) =>
            families(weapon).some((type) =>
              drawsFromBin({ id: weapon.id, ammoWeaponType: type }, bin),
            ),
          ),
      );
      if (unclaimed)
        starved.push(`${file}: ${hungry.map(({ name }) => name).join(', ')}`);
    }
  }
  expect(starved).toEqual([]);
}, 120_000);

it("gives every one-shot mount of a 'Mech or vehicle its own round", () => {
  const missing: string[] = [];
  for (const family of ['battlemechs', 'vehicles']) {
    for (const file of catalogUnitFiles(family)) {
      const source = readCatalogUnit(file);
      const mounts = ((source.equipment ?? []) as { id: string }[]).filter(
        ({ id }) => /-i?-?os$|ios$|\dos$/.test(id),
      );
      if (mounts.length === 0) continue;
      const unit = adaptUnitFromData(source);
      const rounds = Object.values(unit.ammoState ?? {}).filter(
        (bin) => bin.weaponId !== undefined,
      ).length;
      if (rounds < mounts.length)
        missing.push(`${file}: ${mounts.map(({ id }) => id).join(', ')}`);
    }
  }
  expect(missing).toEqual([]);
}, 120_000);
