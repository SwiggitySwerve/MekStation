/**
 * The ammunition a catalog 'Mech takes into a battle is the ammunition its
 * file lists: one bin per ammunition slot, and none for a weapon whose name
 * resembles its ammunition. MegaMek builds each bin from the exact name of the
 * slot (MtfFile.java:1052-1056; EquipmentType.get, 48fcb2f64).
 */
import {
  ammoStatsForCriticalSlot,
  defaultCatalogAmmoLookup,
} from '@/simulation/runner/UnitHydrationAmmo';
import { hydrateCriticalSlotManifestFromFullUnit } from '@/simulation/runner/UnitHydrationCriticalSlots';
import { GameEventType } from '@/types/gameplay';
import { getTotalAmmo } from '@/utils/gameplay/ammoTracking/state';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';
import { applyCriticalHitEffect } from '@/utils/gameplay/criticalHitResolution/effects';
import { parsePipeSeparatedCritEntry } from '@/utils/physical/criticalSlotUtils';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';

const MECHS = 'battlemechs';

function battleBins(file: string): readonly string[] {
  const { attacker, session } = catalogBattle(file, 6);
  const { ammoState } = session.getSession().currentState.units[attacker.id];
  return Object.values(ammoState ?? {})
    .map((bin) => `${bin.location} ${bin.binId.split('-')[1]}`)
    .sort();
}

describe('ammunition bins of a catalog BattleMech in battle', () => {
  it('gives Arctic Wolf Prime its four Streak bins and none for its launchers', () => {
    expect(
      battleBins(`${MECHS}/4-clan-invasion/advanced/Arctic Wolf Prime`),
    ).toEqual([
      'left_torso 7',
      'left_torso 8',
      'right_torso 7',
      'right_torso 8',
    ]);
  });

  it('does not make a bin of an anti-missile system or an MRM launcher', () => {
    expect(
      battleBins(`${MECHS}/2-star-league/advanced/Bombardier BMB-12D`),
    ).toHaveLength(4);
    expect(
      battleBins(`${MECHS}/4-clan-invasion/advanced/Akuma AKU-1X`),
    ).toHaveLength(6);
  });

  it('gives Turkina X its six Artemis V bins', () => {
    expect(
      battleBins(`${MECHS}/5-civil-war/experimental/Turkina X`),
    ).toHaveLength(6);
  });
});

/**
 * A superheavy 'Mech carries two tons of one ammunition in a slot, written
 * `X Ammo|X Ammo`. MegaMek mounts both (MtfFile.java:1044-1049, 1130-1150,
 * 48fcb2f64), and one critical hit destroys both (Entity.java:13903-13924).
 */
describe('two ammunition bins sharing a superheavy slot', () => {
  const OMEGA = `${MECHS}/5-civil-war/standard/Omega SHP-4X`;

  it('gives Omega SHP-4X both bins of its seven shared slots', () => {
    const { attacker, session } = catalogBattle(OMEGA, 6);
    const bins = Object.values(
      session.getSession().currentState.units[attacker.id].ammoState ?? {},
    );
    const gauss = bins.filter((bin) => bin.weaponType.includes('gauss'));
    expect(gauss).toHaveLength(10);
    expect(gauss.reduce((sum, bin) => sum + bin.remainingRounds, 0)).toBe(80);
    expect(bins).toHaveLength(14);
  });

  it('destroys both bins with one critical hit on the slot', () => {
    const slot = hydrateCriticalSlotManifestFromFullUnit(
      readCatalogUnit(OMEGA),
    )?.left_torso.find((entry) => entry.slotIndex === 6);
    if (!slot) throw new Error('Omega SHP-4X has no slot 7 in its left torso');
    const { events } = applyCriticalHitEffect(
      slot,
      'omega',
      'left_torso',
      buildDefaultComponentDamageState(),
    );
    const { attacker, session } = catalogBattle(OMEGA, 6);
    const { ammoState } = session.getSession().currentState.units[attacker.id];
    const hit = events.flatMap((event) =>
      event.type === 'critical_hit_resolved' ? [event.payload] : [],
    );
    expect(hit.map((payload) => payload.componentName)).toEqual([
      'IS Gauss Ammo',
      'IS Gauss Ammo',
    ]);
    const ids = hit.map((payload) => payload.ammoBinId ?? '');
    expect(new Set(ids).size).toBe(2);
    expect(ids.map((id) => ammoState?.[id]?.location)).toEqual([
      'left_torso',
      'left_torso',
    ]);
  });
});

// Named in the unit files, but absent from the ammunition catalog.
// AmmoType.java: ISFluidGun Ammo, IS Ammo Nail/Rivet - Full and
// CLArrowIVClusterAmmo.
const WITHOUT_CATALOG_RECORD = [
  'CLArrowIVClusterAmmo',
  'IS Ammo Nail/Rivet - Full',
  'ISFluidGun Ammo',
];

it('recognizes every ammunition slot in the catalog and nothing else', () => {
  const texts = new Set<string>();
  for (const file of catalogUnitFiles(MECHS)) {
    for (const slots of Object.values(
      readCatalogUnit(file).criticalSlots ?? {},
    )) {
      for (const slot of slots)
        if (slot)
          parsePipeSeparatedCritEntry(slot).forEach((t) => texts.add(t));
    }
  }
  const lookup = defaultCatalogAmmoLookup();
  // AmmoType.java names: "... Ammo", "... Pods" for Narc, and two whole names.
  const isAmmunition = (text: string): boolean =>
    /ammo/i.test(text) ||
    /narc (?:explosive )?pods/i.test(text) ||
    /^(?:Coolant Pod|ISC3Sensors)\b/.test(text);
  const name = (text: string): string =>
    text.replace(/ \((?:OMNIPOD|ARMORED|R)\)/g, '');
  const single = [...texts];

  expect(
    single.filter(
      (text) => !isAmmunition(text) && ammoStatsForCriticalSlot(text, lookup),
    ),
  ).toEqual([]);
  expect(
    [
      ...new Set(
        single
          .filter(
            (text) =>
              isAmmunition(text) && !ammoStatsForCriticalSlot(text, lookup),
          )
          .map(name),
      ),
    ].sort(),
  ).toEqual(WITHOUT_CATALOG_RECORD);
});

describe('compact Narc rounds of a catalog battle armor squad', () => {
  const SQUAD =
    'battlearmor/Grenadier Battle Armor (Hunter-Killer) [NARC](Sqd4)';

  it('gives each trooper three shots of their own launcher', () => {
    const battle = catalogBattle(SQUAD, 2);
    const launchers = battle.attacker.weapons
      .filter(({ name }) => name === 'Narc (Compact)')
      .map(({ id }) => id);
    const left = () => {
      const unit = battle.session.getSession().currentState.units.attacker;
      return launchers.map((id) =>
        getTotalAmmo(unit.ammoState ?? {}, 'Narc (Compact)', id),
      );
    };
    expect(left()).toEqual([3, 3, 3, 3]);

    for (const after of [2, 1, 0]) {
      battle.fire([launchers[0]], [1, 1]);
      expect(left()).toEqual([after, 3, 3, 3]);
      battle.nextWeaponPhase();
    }
    // The other troopers' rounds are not this launcher's to fire.
    const { events } = battle.fire([launchers[0]], [1, 1]);
    expect(
      events.filter(({ type }) => type === GameEventType.AttackDeclared),
    ).toEqual([]);
  });
});
