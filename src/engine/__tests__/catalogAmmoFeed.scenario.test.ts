/**
 * A weapon fires from the ammunition its unit carries. MegaMek feeds it from
 * any bin of its ammunition type and rack size (AmmoType.isAmmoValid,
 * AmmoType.java:17147-17155) and gives a one-shot launcher a round of its own
 * (Entity.java:5117-5175, 48fcb2f64).
 */
import type { IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { consumeAmmo, isEnergyWeapon } from '@/utils/gameplay/ammoTracking';
import { explosionDamagePerRound } from '@/utils/gameplay/ammoTracking/roundDamage';
import {
  ammoFromWeapons,
  hasAmmoForAI,
  selectedAmmoWeaponType,
} from '@/utils/gameplay/ammoTracking/weapons';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';

const MECHS = 'battlemechs';
const HIT = [6, 5];

const ofType = (events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type);

/** Fire the first mount of a weapon, and say whether it fired. */
function fires(
  battle: ReturnType<typeof catalogBattle>,
  weapon: string,
): { fired: boolean; consumed: number } {
  const id = battle.attacker.weapons.find((entry) =>
    entry.ammoWeaponType?.includes(weapon),
  )?.id;
  if (!id) throw new Error(`No ${weapon} on the unit`);
  const { events } = battle.fire([id], HIT);
  return {
    fired: ofType(events, GameEventType.AttackResolved).length > 0,
    consumed: ofType(events, GameEventType.AmmoConsumed).length,
  };
}

function find(name: string): string {
  const file = catalogUnitFiles(MECHS).find((path) =>
    path.endsWith(`/${name}`),
  );
  if (!file) throw new Error(`No unit file ${name}`);
  return file;
}

describe('ammunition of a catalog BattleMech weapon in battle', () => {
  it.each([
    ['Highlander HGN-732', 'gauss-rifle'],
    ['Highlander HGN-732', 'lrm-20'],
    ['Arctic Wolf Prime', 'streak-srm-6'],
  ])('%s fires its %s from its own bins', (unit, weapon) => {
    expect(fires(catalogBattle(find(unit), 6), weapon)).toEqual({
      fired: true,
      consumed: 1,
    });
  });

  it('fires a rocket launcher once and then never again', () => {
    const battle = catalogBattle(find('Anubis ABS-3R'), 3);
    expect(fires(battle, 'rl10')).toEqual({ fired: true, consumed: 1 });
    battle.nextWeaponPhase();
    expect(fires(battle, 'rl10')).toEqual({ fired: false, consumed: 0 });
  });

  it('counts a spent rocket launcher as empty for the computer player', () => {
    const battle = catalogBattle(find('Anubis ABS-3R'), 3);
    const { weapons } = battle.attacker;
    const id = weapons.find((entry) =>
      entry.ammoWeaponType?.includes('rl10'),
    )!.id;
    const rounds = () =>
      ammoFromWeapons(
        weapons,
        battle.session.getSession().currentState.units.attacker.ammoState ?? {},
        selectedAmmoWeaponType,
      )[id];
    const launcher = weapons.find((entry) => entry.id === id)!;
    expect(rounds()).toBe(1);
    expect(hasAmmoForAI(launcher, rounds())).toBe(true);
    battle.fire([id], HIT);
    expect(rounds()).toBe(0);
    expect(hasAmmoForAI(launcher, rounds())).toBe(false);
  });

  it('counts the full damage of a Streak round in an ammunition explosion', () => {
    // AmmoMounted.java:89-131: two damage per missile, six missiles.
    const { attacker } = catalogBattle(find('Arctic Wolf Prime'), 6);
    const bins = Object.values(attacker.ammoState ?? {});
    expect(
      bins.map((bin) => explosionDamagePerRound(bin, attacker.weapons)),
    ).toEqual([12, 12, 12, 12]);
  });
});

/** Ammunition in the unit files that the ammunition catalog does not hold. */
const NO_AMMUNITION_RECORD =
  /^(?:fluid-gun|nail-rivet-gun|(?:clan-)?mech-mortar-4)$/;
/** Launchers a unit file lists under the id of the ordinary launcher. */
const FILE_LOST_THE_TYPE =
  /LRT|SRT|Torpedo|\((?:I-?)?OS\)|(?:\d|LRM|SRM)I?OS\b/i;

/** The file calls its Primitive Prototype Autocannon an ordinary AC/10. */
const ORION = 'Orion ON1-H: AC/10';

it('feeds every ammunition weapon on a catalog BattleMech', () => {
  const dry = new Set<string>();
  for (const file of catalogUnitFiles(MECHS)) {
    const source = readCatalogUnit(file);
    const unit = adaptUnitFromData(source);
    const slots = Object.values(source.criticalSlots ?? {})
      .flat()
      .join(' ');
    for (const weapon of unit?.weapons ?? []) {
      const type = weapon.ammoWeaponType ?? weapon.id;
      if (isEnergyWeapon(weapon.name) || NO_AMMUNITION_RECORD.test(type)) {
        continue;
      }
      if (consumeAmmo(unit?.ammoState ?? {}, '', weapon.name, 1, weapon.id)) {
        continue;
      }
      if (!FILE_LOST_THE_TYPE.test(slots))
        dry.add(`${file.split('/').pop() ?? file}: ${weapon.name}`);
    }
  }
  expect([...dry]).toEqual([ORION]);
});
