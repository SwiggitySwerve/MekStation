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

// Named in the unit files, but absent from the ammunition catalog.
// AmmoType.java: ISFluidGun Ammo, IS Ammo Nail/Rivet - Full, Clan Ammo SC
// Mortar-4 and CLArrowIVClusterAmmo.
const WITHOUT_CATALOG_RECORD = [
  'CLArrowIVClusterAmmo',
  'Clan Ammo SC Mortar-4',
  'IS Ammo Nail/Rivet - Full',
  'ISFluidGun Ammo',
];

it('recognizes every ammunition slot in the catalog and nothing else', () => {
  const texts = new Set<string>();
  for (const file of catalogUnitFiles(MECHS)) {
    for (const slots of Object.values(
      readCatalogUnit(file).criticalSlots ?? {},
    )) {
      for (const slot of slots) if (slot) texts.add(slot);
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
  const single = [...texts].filter((text) => !text.includes('|'));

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
