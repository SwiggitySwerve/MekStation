/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import type { IMiniatureMount, IMountStyle } from '../types';

import {
  describeMountStyle,
  mountStyle,
  type MountStyleBasis,
} from '../mountStyle';

const RECORDED = {
  total: 1718,
  basis: { id: 1058, name: 11, category: 649, fallback: 0 },
  byCategory: {
    Ammunition: 444,
    'Ballistic Weapon': 4,
    'Energy Weapon': 1,
    'Misc Equipment': 209,
    'Missile Weapon': 2,
  },
  ammoDrift: 80,
};
/** Non-ammunition items whose identity alone draws differently from the live mount. */
const ID_ONLY_DRIFT = [
  'bacargolifter-registry',
  'badropchutecamo',
  'badropchutereuse',
  'badropchutestd',
  'bamea',
  'baminelauncher-registry',
  'bashotgunmicrophone',
  'bombrlp-registry',
  'centurion-weapon-system-registry',
  'clbamicrobomb-registry',
  'fire-extinguisher-registry',
  'fusillade-registry',
  'screen-launcher-registry',
];

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

const mount = (
  equipmentId: string,
  extra: Partial<IMiniatureMount> = {},
): IMiniatureMount => ({
  instanceId: `test:${equipmentId}`,
  equipmentId,
  name: equipmentId,
  ...extra,
});

type Row = readonly [id: string, style: IMountStyle];
const visible = (
  family: IMountStyle['family'],
  size: IMountStyle['size'],
  extra: Partial<IMountStyle> = {},
): IMountStyle => ({ family, size, internal: false, ...extra });
const inside = (
  family: IMountStyle['family'],
  extra: Partial<IMountStyle> = {},
): IMountStyle => ({ family, size: 1, internal: true, ...extra });

const ROWS: readonly Row[] = [
  ['medium-laser', visible('laser', 2)],
  ['small-laser', visible('laser', 1)],
  ['er-large-laser', visible('laser', 3, { variant: 'er' })],
  ['isermediumlaser', visible('laser', 2, { variant: 'er' })],
  ['er-micro-laser', visible('laser', 1, { variant: 'er' })],
  ['heavy-medium-laser', visible('laser', 2, { variant: 'heavy' })],
  [
    'improved-heavy-large-laser',
    visible('laser', 3, { variant: 'improved-heavy' }),
  ],
  ['medium-vsp-laser', visible('laser', 2, { variant: 'vsp' })],
  [
    'Medium Variable Speed Pulse Laser',
    visible('laser', 2, { variant: 'vsp' }),
  ],
  [
    'small-re-engineered-laser',
    visible('laser', 1, { variant: 're-engineered' }),
  ],
  [
    'Medium Re-engineered Laser',
    visible('laser', 2, { variant: 're-engineered' }),
  ],
  [
    'ISLargeReengineeredLaser',
    visible('laser', 3, { variant: 're-engineered' }),
  ],
  ['xl-engine', inside('utility')],
  ['ISFusionEngine', inside('utility')],
  ['Rifle (Cannon, Heavy)', visible('autocannon', 3)],
  ['rifle-cannon-medium', visible('autocannon', 2)],
  ['rifle-cannon-light', visible('autocannon', 1)],
  ['rifle-cannon-heavy-ammo', inside('ammo')],
  ['laser-ams', visible('laser', 1, { variant: 'ams' })],
  ['small-pulse-laser', visible('pulse', 1)],
  ['er-medium-pulse-laser', visible('pulse', 2, { variant: 'er' })],
  ['large-x-pulse-laser', visible('pulse', 3, { variant: 'x-pulse' })],
  ['ppc', visible('ppc', 2)],
  ['er-ppc', visible('ppc', 2, { variant: 'er' })],
  ['heavy-ppc', visible('ppc', 3, { variant: 'heavy' })],
  ['light-ppc', visible('ppc', 1, { variant: 'light' })],
  ['snub-nose-ppc', visible('ppc', 2, { variant: 'snub' })],
  // Enhanced PPC: both stock ids and both display names.
  ['clwerppc-registry', visible('ppc', 2, { variant: 'enhanced' })],
  ['Enhanced PPC', visible('ppc', 2, { variant: 'enhanced' })],
  ['enhanced-er-ppc', visible('ppc', 2, { variant: 'enhanced' })],
  ['Enhanced ER PPC', visible('ppc', 2, { variant: 'enhanced' })],
  ['plasma-rifle', visible('ppc', 2, { variant: 'plasma' })],
  ['plasma-cannon', visible('ppc', 3, { variant: 'plasma' })],
  ['flamer', visible('flamer', 1)],
  ['er-flamer', visible('flamer', 1, { variant: 'er' })],
  ['heavy-flamer', visible('flamer', 2, { variant: 'heavy' })],
  ['gauss-rifle', visible('gauss', 2)],
  ['heavy-gauss-rifle', visible('gauss', 3, { variant: 'heavy' })],
  ['light-gauss-rifle', visible('gauss', 1, { variant: 'light' })],
  ['ap-gauss-rifle', visible('gauss', 1, { variant: 'ap' })],
  ['hag-20', visible('gauss', 2, { rating: 20, variant: 'hyper' })],
  ['hag-40', visible('gauss', 3, { rating: 40, variant: 'hyper' })],
  ['ac-2', visible('autocannon', 1, { rating: 2 })],
  ['ac-10', visible('autocannon', 2, { rating: 10 })],
  ['ac-20', visible('autocannon', 3, { rating: 20 })],
  ['uac-20', visible('autocannon', 3, { rating: 20, variant: 'ultra' })],
  ['ultra-ac-5', visible('autocannon', 1, { rating: 5, variant: 'ultra' })],
  ['lb-10-x-ac', visible('autocannon', 2, { rating: 10, variant: 'lb-x' })],
  ['light-ac-5', visible('autocannon', 1, { rating: 5, variant: 'light' })],
  ['protomech-ac-8', visible('autocannon', 2, { rating: 8, variant: 'proto' })],
  ['rotary-ac-5', visible('rotary', 1, { rating: 5 })],
  ['machine-gun', visible('machine-gun', 1)],
  ['heavy-machine-gun', visible('machine-gun', 1, { variant: 'heavy' })],
  ['machine-gun-array', visible('machine-gun', 2, { variant: 'array' })],
  ['anti-missile-system', visible('machine-gun', 1, { variant: 'ams' })],
  [
    'sniper-rifle-lancelot-mk-v',
    visible('machine-gun', 1, { variant: 'small-arms' }),
  ],
  ['lrm-20', visible('missile', 3, { rating: 20, variant: 'lrm' })],
  ['srm-6', visible('missile', 1, { rating: 6, variant: 'srm' })],
  ['mrm-10', visible('missile', 2, { rating: 10, variant: 'mrm' })],
  ['atm-12', visible('missile', 2, { rating: 12, variant: 'atm' })],
  ['mml-7', visible('missile', 2, { rating: 7, variant: 'mml' })],
  ['lrt-15', visible('missile', 2, { rating: 15, variant: 'torpedo' })],
  // Spelled-out torpedo identities carry the same tube count as LRT/SRT ids.
  ['lrtorpedo15', visible('missile', 2, { rating: 15, variant: 'torpedo' })],
  ['lrtorpedo5', visible('missile', 1, { rating: 5, variant: 'torpedo' })],
  ['lrtorpedo20', visible('missile', 3, { rating: 20, variant: 'torpedo' })],
  ['lrtorpedo10-os', visible('missile', 2, { rating: 10, variant: 'torpedo' })],
  ['srtorpedo4', visible('missile', 1, { rating: 4, variant: 'torpedo' })],
  ['ammo-lrtorpedo-15', inside('ammo')],
  // Add-ons work through a weapon; they are not a second barrel.
  ['ppc-capacitor', inside('utility')],
  ['PPC Capacitor', inside('utility')],
  ['laserinsulator', inside('utility')],
  ['Laser Insulator', inside('utility')],
  ['risclaserpulsemodule', inside('utility')],
  ['RISC Laser Pulse Module', inside('utility')],
  ['Apollo MRM FCS', inside('electronics')],
  ['Prototype Artemis IV FCS', inside('electronics')],
  ['isrischyperlaser-registry', visible('laser', 2)],
  [
    'extended-lrm-15',
    visible('missile', 2, { rating: 15, variant: 'extended' }),
  ],
  ['narc', visible('missile', 1, { variant: 'narc' })],
  ['streak-srm-6', visible('streak', 1, { rating: 6, variant: 'srm' })],
  ['streak-lrm-20', visible('streak', 3, { rating: 20, variant: 'lrm' })],
  [
    'clstreaksrm2-os-registry',
    visible('streak', 1, { rating: 2, variant: 'srm' }),
  ],
  ['rocket-launcher-10', visible('rocket', 2, { rating: 10 })],
  ['rl3', visible('rocket', 1, { rating: 3 })],
  // Arrow IV launchers draw their own part; tube artillery keeps the plain one.
  ['arrow-iv', visible('artillery', 3, { variant: 'arrow-iv' })],
  ['arrow-iv-launcher', visible('artillery', 3, { variant: 'arrow-iv' })],
  ['Arrow IV Launcher', visible('artillery', 3, { variant: 'arrow-iv' })],
  ['clan-arrow-iv-launcher', visible('artillery', 3, { variant: 'arrow-iv' })],
  [
    'Arrow IV Launcher (Clan)',
    visible('artillery', 3, { variant: 'arrow-iv' }),
  ],
  ['ISArrowIV', visible('artillery', 3, { variant: 'arrow-iv' })],
  ['CLArrowIV (OMNIPOD)', visible('artillery', 3, { variant: 'arrow-iv' })],
  [
    'prototypearrowiv-registry',
    visible('artillery', 3, { variant: 'arrow-iv' }),
  ],
  ['Prototype Arrow IV', visible('artillery', 3, { variant: 'arrow-iv' })],
  ['long-tom', visible('artillery', 3)],
  ['islongtomcannon-registry', visible('artillery', 3)],
  ['sniper-cannon', visible('artillery', 3)],
  ['issniper-registry', visible('artillery', 3)],
  ['thumper-cannon', visible('artillery', 2)],
  ['arrowivammo', inside('ammo')],
  ['clarrowivhomingammo-registry', inside('ammo')],
  ['Arrow IV Homing Ammo', inside('ammo')],
  ['CLArrowIVAmmo (OMNIPOD)', inside('ammo')],
  ['mech-mortar-8', visible('artillery', 3, { rating: 8, variant: 'mortar' })],
  ['mech-mortar-1', visible('artillery', 1, { rating: 1, variant: 'mortar' })],
  [
    'naval-autocannon-nac-30-registry',
    visible('artillery', 3, { variant: 'capital' }),
  ],
  ['hatchet', visible('melee', 2, { variant: 'hatchet' })],
  ['talons', visible('melee', 1)],
  ['mediumshield', visible('shield', 2)],
  ['tag', visible('sensor', 1, { variant: 'tag' })],
  ['light-tag', visible('sensor', 1, { variant: 'light-tag' })],
  ['improved-sensors', visible('sensor', 1)],
  ['jump-jet', visible('jump', 1)],
  ['improved-jump-jet', visible('jump', 1, { variant: 'improved' })],
  ['jump-jet-medium', visible('jump', 2)],
  // MegaMek 48fcb2f64 ISC3RemoteSensorLauncher.java:69-80 declares a MissileWeapon.
  ['isc3remotesensorlauncher-registry', visible('missile', 1)],
  ['ISC3RemoteSensorLauncher', visible('missile', 1)],
  ['C3 Remote Sensor Launcher', visible('missile', 1)],
  ['c3-remote-sensor-launcher', visible('missile', 1)],
  ['C3 Remote Sensor Launcher Ammo', inside('ammo')],
  ['c3-computer-master', inside('electronics')],
  ['ISC3Slave', inside('electronics')],
  ['Boosted C3 Master', inside('electronics')],
  ['ecmsuite', inside('electronics')],
  ['targeting-computer', inside('electronics')],
  ['blue-shield-particle-field-damper', inside('electronics')],
  ['Chameleon Light Polarization Shield', inside('electronics')],
  ['chameleon-light-polarization-shield', inside('electronics')],
  ['heat-sink', inside('heat-sink')],
  ['double-heat-sink', inside('heat-sink', { variant: 'double' })],
  ['laser-heat-sink', inside('heat-sink', { variant: 'laser' })],
  ['endo-steel', inside('structure')],
  ['ferro-fibrous', inside('structure')],
  ['case', inside('structure')],
  ['masc', inside('utility')],
  ['tsm', inside('utility')],
  ['supercharger', inside('utility')],
  ['ac-5-ammo', inside('ammo')],
  ['is-ammo-lrm-5-artemis-capable-registry', inside('ammo')],
  ['lb-10-x-cluster-ammo', inside('ammo')],
];

/** Fitted-module subtypes: catalog ids, display names and raw recorded spellings. */
const SUBTYPE_ROWS: readonly Row[] = [
  // Melee: one subtype per recognisable weapon, explicit sizes when named.
  ['Hatchet', visible('melee', 2, { variant: 'hatchet' })],
  ['sword', visible('melee', 2, { variant: 'blade' })],
  ['Sword', visible('melee', 2, { variant: 'blade' })],
  ['retractable-blade', visible('melee', 1, { variant: 'blade' })],
  ['Retractable Blade', visible('melee', 1, { variant: 'blade' })],
  ['smallvibroblade', visible('melee', 1, { variant: 'blade' })],
  ['mediumvibroblade', visible('melee', 2, { variant: 'blade' })],
  ['largevibroblade', visible('melee', 3, { variant: 'blade' })],
  ['ISLargeVibroblade', visible('melee', 3, { variant: 'blade' })],
  ['ISMediumVibroblade', visible('melee', 2, { variant: 'blade' })],
  ['Vibroblade (Small)', visible('melee', 1, { variant: 'blade' })],
  ['Vibroblade (Large)', visible('melee', 3, { variant: 'blade' })],
  ['claw', visible('melee', 1, { variant: 'claw' })],
  ['claws', visible('melee', 1, { variant: 'claw' })],
  ['Claws', visible('melee', 1, { variant: 'claw' })],
  ['chainsaw', visible('melee', 2, { variant: 'saw' })],
  ['buzzsaw', visible('melee', 2, { variant: 'saw' })],
  ['dual-saw', visible('melee', 2, { variant: 'saw' })],
  ['mining-drill', visible('melee', 2, { variant: 'drill' })],
  ['mace', visible('melee', 2, { variant: 'mace' })],
  ['Mace', visible('melee', 2, { variant: 'mace' })],
  // Other tools keep the plain melee fallback.
  ['flail', visible('melee', 2)],
  ['lance', visible('melee', 2)],
  ['chain-whip', visible('melee', 2)],
  ['spikes', visible('melee', 1)],
  ['wrecking-ball', visible('melee', 3)],
  // The Swordfish is a capital missile and its ammunition, never a blade.
  ['sub-capital-missile-launcher-swordfish-registry', visible('missile', 1)],
  ['ammo-swordfish-registry', inside('ammo')],
  // Sensors: searchlights and TAG designators are distinct from the probe default.
  ['searchlight', visible('sensor', 1, { variant: 'searchlight' })],
  ['Searchlight (Mounted)', visible('sensor', 1, { variant: 'searchlight' })],
  ['hhsearchlight', visible('sensor', 1, { variant: 'searchlight' })],
  ['basearchlight', visible('sensor', 1, { variant: 'searchlight' })],
  ['TAG', visible('sensor', 1, { variant: 'tag' })],
  ['CLTAG', visible('sensor', 1, { variant: 'tag' })],
  ['ISTAG', visible('sensor', 1, { variant: 'tag' })],
  ['clan-tag', visible('sensor', 1, { variant: 'tag' })],
  ['TAG (Clan)', visible('sensor', 1, { variant: 'tag' })],
  ['isprototypetag-registry', visible('sensor', 1, { variant: 'tag' })],
  ['ISLightTAG', visible('sensor', 1, { variant: 'light-tag' })],
  ['CLLightTAG', visible('sensor', 1, { variant: 'light-tag' })],
  ['clan-light-tag', visible('sensor', 1, { variant: 'light-tag' })],
  ['TAG (Light)', visible('sensor', 1, { variant: 'light-tag' })],
  ['clbalighttag-registry', visible('sensor', 1, { variant: 'light-tag' })],
  ['active-probe', visible('sensor', 1)],
  ['beagle-active-probe', visible('sensor', 1)],
  ['bloodhound-active-probe', visible('sensor', 1)],
  ['active-probe-light', visible('sensor', 1, { variant: 'light' })],
  ['light-active-probe', visible('sensor', 1, { variant: 'light' })],
  ['Light Active Probe (Clan)', visible('sensor', 1, { variant: 'light' })],
  ['CLLightActiveProbe', visible('sensor', 1, { variant: 'light' })],
  // Jump jets: light, medium and heavy draw at sizes 1, 2 and 3.
  ['jump-jet-light', visible('jump', 1)],
  ['jump-jet-heavy', visible('jump', 3)],
  ['Jump Jet (Heavy)', visible('jump', 3)],
  ['improved-jump-jet-light', visible('jump', 1, { variant: 'improved' })],
  ['improved-jump-jet-medium', visible('jump', 2, { variant: 'improved' })],
  ['improved-jump-jet-heavy', visible('jump', 3, { variant: 'improved' })],
  ['Improved Jump Jet (Heavy)', visible('jump', 3, { variant: 'improved' })],
  // Internal systems stay inside, whatever their names share with sensors.
  ['chameleon-light-polarization-shield', inside('electronics')],
  ['laserinsulator', inside('utility')],
];

describe('mountStyle', () => {
  it.each(ROWS)('%s', (id, style) => {
    expect(mountStyle(mount(id))).toEqual(style);
  });

  it.each(SUBTYPE_ROWS)('subtype %s', (id, style) => {
    expect(mountStyle(mount(id))).toEqual(style);
  });

  it('reads the identity before the display name', () => {
    expect(mountStyle(mount('ppc', { name: 'Medium Laser' })).family).toBe(
      'ppc',
    );
    expect(describeMountStyle(mount('ppc')).basis).toBe('id');
  });

  it('uses the name, then the category, when the identity is unknown', () => {
    expect(describeMountStyle(mount('x-1', { name: 'AC/5 Ammo' }))).toEqual({
      basis: 'name',
      style: inside('ammo'),
    });
    expect(
      describeMountStyle(
        mount('x-2', { category: EquipmentCategory.ENERGY_WEAPON }),
      ),
    ).toEqual({ basis: 'category', style: visible('laser', 1) });
    expect(describeMountStyle(mount('x-3'))).toEqual({
      basis: 'fallback',
      style: inside('utility'),
    });
  });

  it('treats ammunition category as ammunition even with a weapon identity', () => {
    // The catalog reuses some weapon ids for their ammunition ("mrm-10").
    const ammo = mount('mrm-10', {
      name: 'MRM 10',
      category: EquipmentCategory.AMMUNITION,
    });
    expect(describeMountStyle(ammo)).toEqual({
      basis: 'category',
      style: inside('ammo'),
    });
    expect(mountStyle(mount('mrm-10')).family).toBe('missile');
  });

  it('draws a live Arrow IV launcher as Arrow IV and its ammunition inside', () => {
    const launcher = mount('clan-arrow-iv-launcher', {
      name: 'Arrow IV Launcher (Clan)',
      category: EquipmentCategory.ARTILLERY,
    });
    expect(describeMountStyle(launcher)).toEqual({
      basis: 'id',
      style: visible('artillery', 3, { variant: 'arrow-iv' }),
    });
    const ammo = mount('arrowivammo', {
      name: 'Arrow IV Ammo',
      category: EquipmentCategory.AMMUNITION,
    });
    expect(mountStyle(ammo)).toEqual(inside('ammo'));
  });

  it('draws a stock id the same as its display name for torpedoes and Enhanced PPCs', () => {
    const pairs = [
      ['lrtorpedo15', 'LRT 15'],
      ['lrt-15-registry', 'LRT 15'],
      ['srtorpedo4', 'SRT 4'],
      ['srt-4-registry', 'SRT 4'],
      ['clwerppc-registry', 'Enhanced PPC'],
      ['enhanced-er-ppc', 'Enhanced ER PPC'],
    ] as const;
    for (const [id, name] of pairs) {
      const byName = mountStyle(mount('unknown-id', { name }));
      expect([id, mountStyle(mount(id))]).toEqual([id, byName]);
    }
  });

  it('ignores slots, weight and location', () => {
    const plain = mountStyle(mount('ac-20'));
    expect(
      mountStyle(mount('ac-20', { weight: 99, criticalSlots: 1, slots: [0] })),
    ).toEqual(plain);
  });
});

describe('mountStyle catalog coverage', () => {
  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  it('classifies every catalog item; records what only the category or name decides', () => {
    const lookup = getEquipmentLookupService();
    // Every weapon, ammunition and electronics item, plus every misc item
    // (heat sinks, jump jets and lookup-only systems included).
    const items = [
      ...lookup
        .getAllEquipment()
        .filter((item) => item.category !== EquipmentCategory.MISC_EQUIPMENT),
      ...getEquipmentLoader()
        .getAllMiscEquipment()
        .map((misc) => ({
          id: misc.id,
          name: misc.name,
          category:
            lookup.getById(misc.id)?.category ??
            EquipmentCategory.MISC_EQUIPMENT,
        })),
    ];
    const basis: Record<MountStyleBasis, number> = {
      id: 0,
      name: 0,
      category: 0,
      fallback: 0,
    };
    const byCategory: Record<string, number> = {};
    const drift: string[] = [];
    let ammoDrift = 0;
    for (const item of items) {
      const live = describeMountStyle(
        mount(item.id, { name: item.name, category: item.category }),
      );
      basis[live.basis] += 1;
      expect([1, 2, 3]).toContain(live.style.size);
      if (live.basis !== 'id')
        byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
      const stock = mountStyle(mount(item.id));
      if (JSON.stringify(stock) === JSON.stringify(live.style)) continue;
      if (item.category === EquipmentCategory.AMMUNITION) ammoDrift += 1;
      else drift.push(item.id);
    }
    // Measured 2026-12-16 against public/data/equipment/official.
    expect({ total: items.length, basis, byCategory, ammoDrift }).toEqual(
      RECORDED,
    );
    // Unrecognised identities: the live name or category still picks a family,
    // while an id-only stock entry falls back to an internal utility part.
    expect(drift.sort()).toEqual(ID_ONLY_DRIFT);
  });
});
