import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  formatResolutionBaseline,
  readResolutionBaseline,
} from './resolution-baseline.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const option = (flag) => process.argv[process.argv.indexOf(flag) + 1];
// Guards that an equipment name in a saved design or an import still finds the
// same item. resolution-before.json records the answer of every lookup API for
// every name; any recorded answer that changes fails here. After an intended
// change, list it with its reason in INTENDED_SHIFTS. To record everything anew,
// run `node scripts/equipment-catalog/resolution.test.mjs --record` from the
// repository root and review the pairs it prints.
//
// Identity rules the recording holds (MegaMek 48fcb2f64; weapon classes are
// under megamek/src/megamek/common/weapons/). "Unit loader" rules apply where
// the unit's tech base is known; APIs without it keep their own answer.
// - A name marked "[IS]" or "(Clan)" finds that side's item whatever the unit's
//   tech base (unit loader; MtfFile.java:1052-1064,1210-1212).
// - A native name with its own CL or IS prefix keeps its own side on every
//   unit (unit loader): Java's EquipmentType lookup is by name.
// - A slot-less (vehicle) ammunition bin takes the Java AmmoType that scores its
//   BV (unit loader): Clan Ammo LRM-20 is BV 27, not the IS 23.
// - Plain Clan CASE II is 0.5 t (MiscType.java:4839-4845); ISCASEII is 1.0 t
//   (4809-4815).
// - flamer-vehicle is the separate BV-5 vehicle flamer (ISVehicleFlamer.java:77).
// - The C3 Remote Sensor Launcher is its own BV-30 missile weapon, not the C3
//   master (ISC3RemoteSensorLauncher.java:69-80).
// - IS LB-X and Streak SRM ammunition names find IS records, not generic or
//   Clan ones (AmmoType.java createISLB2XAmmo and siblings; 10617, 10649,
//   10679). IS Streak SRM 2 prints 50 shots per ton (10628).
// - "Sniper" is the BV-85 artillery piece (artillery/Sniper.java), and islongtom
//   the 30 t Long Tom artillery, not the 20 t cannon (LongTom.java:58,71).
// - IS BattleArmor LRM and SRM, IS torpedo, unofficial IS MRM, IS Narc one-shot
//   and one-shot launcher names find their own Java records.
// - CLRocketLauncher10Prototype and 15Prototype are the prototype launchers
//   (PrototypeRL15.java:54-57,77-83), not RL/10 and RL/15.
// - Decorated IS machine gun array ids (islmgast, ismgast, islmga:omni) are the
//   0.5 t IS arrays (ISLightMGA.java:69,82; ISMGA.java:70,83), not the 0.25 t
//   Clan ones.
// - The Primitive PPC makes 15 heat, a PPC 10, so they are separate items
//   (ISPPCPrimitive.java:64).
// - A Clan unit's ER Flamer is CLERFlamer (flamers/clan/CLERFlamer.java), and
//   CLNarcBeacon is the Clan launcher (other/clan/CLNarc.java:57).
// - On Clan units mech-mortar-8 is the Clan Mech Mortar-8 (5 t, 3 slots).
//   tsemp-one-shot is ISTSEMPOneShot (4 t, 3 slots), not the TSEMP Cannon, and
//   the Clan armored motive system token is CLArmoredMotiveSystem (10%).

const UNIT_LOADER = ['unitLoaderIS', 'unitLoaderClan', 'unitLoaderMixed'];
const PRINTING = ['printingWeapon', 'printingWeaponId'];
const PROTOTYPE_10 = 'clrocketlauncher10prototype-registry';
const PROTOTYPE_15 = 'clrocketlauncher15prototype-registry';
const PROTOTYPE_20 = 'rocketlauncher20prototype-registry';
// Intended changes since the recording, each with its reason. The test accepts
// exactly these: another change fails, and so does an entry that no longer
// occurs. Empty the list after a --record. Rows: name, recorded item, item now,
// lookups.
const INTENDED_SHIFTS = [
  {
    reason:
      'The catalog has the Clan light machine gun bins of its own now; a name that says Clan finds them, not the Inner Sphere bin (AmmoType.java:6754-6762, 6818-6826).',
    rows: ['full', 'half'].flatMap((size) => {
      const old = `light-machine-gun-ammo-${size}`;
      const loader = [
        ...UNIT_LOADER,
        'unitLoaderAmmoIS',
        'unitLoaderAmmoClan',
        'physicalAmmo',
      ];
      const byId = [
        ...loader,
        'normalizer',
        'equipment',
        'ammunition',
        'hydrationAmmo',
      ];
      const native = `Clan Light Machine Gun Ammo - ${size === 'full' ? 'Full' : 'Half'}`;
      const named = [
        ...[native, `clan-${old}`].map((name) => [name, [...byId, 'registry']]),
        ...[
          `clammolightmachinegun${size}`,
          `clanammolightmachinegun${size}`,
          `clanlightmachinegunammo${size}`,
          `cllightmachinegunammo${size}`,
          ...(size === 'half' ? [`${native} (OMNIPOD)`] : []),
        ].map((name) => [name, [...loader, 'registry']]),
        ...(size === 'half'
          ? [`${native}:OMNI`, `clan-${old}:omni`].map((name) => [name, byId])
          : []),
      ];
      return named.map(([name, apis]) => [name, old, `clan-${old}`, apis]);
    }),
  },
  {
    reason:
      'A file without slots names the item for MegaMek alone, which reads an IS name as the Inner Sphere item on a Clan unit too (EquipmentType.java:875-890). Our own export writes these names.',
    rows: [
      ...['ISArrowIV', 'isarrowiv', 'ISArrowIV:OMNI', 'isarrowiv:omni'].map(
        (name) => [
          name,
          'clan-arrow-iv-launcher',
          'arrow-iv-launcher',
          ['unitLoaderClan'],
        ],
      ),
      ...['ISRotaryAC2', 'isrotaryac2'].map((name) => [
        name,
        'clan-rac-2',
        'rac-2',
        ['unitLoaderClan'],
      ]),
      ...['ISRotaryAC5', 'isrotaryac5'].map((name) => [
        name,
        'clan-rac-5',
        'rac-5',
        ['unitLoaderClan'],
      ]),
      ...['ISSRM4OS', 'issrm4os'].map((name) => [
        name,
        'clan-srm-4',
        'issrm4os-registry',
        ['unitLoaderClan'],
      ]),
    ],
  },
  {
    reason:
      'The sponson mark is not part of the name (BLKFile.java:293-300), so a sponson array is the 0.5 t IS array (ISLightMGA.java:69,82; ISMGA.java:70,83), not the 0.25 t Clan one.',
    rows: [
      ['ISLMGA(ST)', 'lmga', 'islmga-registry'],
      ['ISMGA(ST)', 'mga', 'ismga-registry'],
    ].map((row) => [...row, ['unitLoaderIS', 'unitLoaderClan']]),
  },
  {
    reason:
      'The native name is the prototype launcher (15, 18 or 19 BV), not the production RL/10, RL/15 or RL/20 (PrototypeRL10/15/20.java:55-67).',
    rows: [
      ['CLRocketLauncher10Prototype', 'rl10', PROTOTYPE_10, ['registry']],
      ['clrocketlauncher10prototype', 'rl10', PROTOTYPE_10, ['registry']],
      ['CLRocketLauncher15Prototype', 'rl15', PROTOTYPE_15, ['registry']],
      ['clrocketlauncher15prototype', 'rl15', PROTOTYPE_15, ['registry']],
      [
        'CLRocketLauncher20Prototype',
        'rl20',
        PROTOTYPE_20,
        [...UNIT_LOADER, 'registry'],
      ],
    ],
  },
  {
    reason:
      'The dashed list ids of the same prototype launchers (PrototypeRL10/15/20.java:55-67) led to the production launchers.',
    rows: [
      ...['prototype-rocket-launcher-10', 'rocket-launcher-10-pp'].map(
        (name) => [name, 'rl10', PROTOTYPE_10, [...UNIT_LOADER, 'registry']],
      ),
      ...['prototype-rocket-launcher-15', 'rocket-launcher-15-pp'].map(
        (name) => [name, 'rl15', PROTOTYPE_15, [...UNIT_LOADER, 'registry']],
      ),
      ['prototype-rocket-launcher-20', 'rl20', PROTOTYPE_20, ['registry']],
      [
        'rocket-launcher-20-pp',
        'rl20',
        PROTOTYPE_20,
        [...UNIT_LOADER, 'registry'],
      ],
    ],
  },
  {
    reason:
      'Printing matched part of the name and took the one-tube or two-tube launcher.',
    rows: [
      ['Prototype Rocket Launcher 10', 'rl1', PROTOTYPE_10, PRINTING],
      ['Prototype Rocket Launcher 15', 'rl1', PROTOTYPE_15, PRINTING],
      ['Prototype Rocket Launcher 20', 'rl2', PROTOTYPE_20, PRINTING],
    ],
  },
  {
    reason:
      'The catalog has the Clan Rotary AC/10 and AC/20 bins now; a Clan bin name finds them, not the Inner Sphere bin (CLRotaryAC10 Ammo, CLRotaryAC20 Ammo in AmmoType.java).',
    rows: [
      [
        'CL Rotary AC/10 Ammo',
        'rotaryac10',
        'clan-rotaryac10',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'CL Rotary AC/20 Ammo',
        'rotaryac20',
        'clan-rotaryac20',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'CLRotaryAC10',
        'rotaryac10',
        'clan-rotaryac10',
        ['ammunition', 'physicalAmmo'],
      ],
      [
        'CLRotaryAC10 Ammo',
        'rotaryac10',
        'clan-rotaryac10',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'CLRotaryAC20',
        'rotaryac20',
        'clan-rotaryac20',
        ['ammunition', 'physicalAmmo'],
      ],
      [
        'CLRotaryAC20 Ammo',
        'rotaryac20',
        'clan-rotaryac20',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'clammorotaryac10',
        'rotaryac10',
        'clan-rotaryac10',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'clammorotaryac20',
        'rotaryac20',
        'clan-rotaryac20',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'clanammorotaryac10',
        'rotaryac10',
        'clan-rotaryac10',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'clanammorotaryac20',
        'rotaryac20',
        'clan-rotaryac20',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'clanrotaryac10ammo',
        'rotaryac10',
        'clan-rotaryac10',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'clanrotaryac20ammo',
        'rotaryac20',
        'clan-rotaryac20',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'clrotaryac10ammo',
        'rotaryac10',
        'clan-rotaryac10',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'clrotaryac20ammo',
        'rotaryac20',
        'clan-rotaryac20',
        [
          'unitLoaderIS',
          'unitLoaderClan',
          'unitLoaderMixed',
          'unitLoaderAmmoIS',
          'unitLoaderAmmoClan',
          'physicalAmmo',
          'registry',
        ],
      ],
      [
        'rotaryac10',
        'rotaryac10',
        'clan-rotaryac10',
        ['unitLoaderClan', 'unitLoaderAmmoClan'],
      ],
      [
        'rotaryac20',
        'rotaryac20',
        'clan-rotaryac20',
        ['unitLoaderClan', 'unitLoaderAmmoClan'],
      ],
    ],
  },
  {
    reason:
      'The catalog has these guns now; printing matched part of the name and took a standard autocannon or LB-X (UACWeapon.java, LBXACWeapon.java, GACWeapon.java and ISAC10i.java under weapons/).',
    rows: [
      ['AC/10i', 'ac-10', 'ac-10i', ['printingWeapon', 'printingWeaponId']],
      ['GAC/2', 'ac-2', 'gac-2', ['printingWeapon', 'printingWeaponId']],
      [
        'LB 2-X AC (THB)',
        'lb-2-x-ac',
        'lb-2-x-ac-thb',
        ['printingWeapon', 'printingWeaponId'],
      ],
      [
        'LB 20-X AC (THB)',
        'lb-20-x-ac',
        'lb-20-x-ac-thb',
        ['printingWeapon', 'printingWeaponId'],
      ],
      [
        'LB 5-X AC (THB)',
        'lb-5-x-ac',
        'lb-5-x-ac-thb',
        ['printingWeapon', 'printingWeaponId'],
      ],
      [
        'Ultra AC/10 (THB)',
        'ac-10',
        'ultra-ac-10-thb',
        ['printingWeapon', 'printingWeaponId'],
      ],
      [
        'Ultra AC/2 (THB)',
        'ac-2',
        'ultra-ac-2-thb',
        ['printingWeapon', 'printingWeaponId'],
      ],
      [
        'Ultra AC/20 (THB)',
        'ac-2',
        'ultra-ac-20-thb',
        ['printingWeapon', 'printingWeaponId'],
      ],
    ],
  },
  {
    reason:
      'AC/2 precision rounds come 27 to the ton, 45 over five thirds, not 22 (PRECISION_MUNITION_MUTATOR, AmmoType.java:1108-1118).',
    rows: ['AC/2 Precision Ammo', 'ac-2-precision-ammo'].map((name) => [
      name,
      '#22',
      '#27',
      ['printingAmmoShots'],
    ]),
  },
  {
    reason:
      'Armor-piercing rounds come 36 to the ton for the AC/2 and 16 for the AC/5, the standard shots over five quarters (ARMOR_PIERCING_MUNITION_MUTATOR, AmmoType.java:1054-1066), not 22 and 10.',
    rows: [
      ['AC/2 Armor-Piercing Ammo', 'ac-2-ap-ammo', '#22', '#36'],
      ['AC/5 Armor-Piercing Ammo', 'ac-5-ap-ammo', '#10', '#16'],
    ].flatMap(([name, id, old, now]) =>
      [name, id].map((key) => [key, old, now, ['printingAmmoShots']]),
    ),
  },
];

async function capture(root, inputs) {
  process.chdir(root);
  const require = createRequire(resolve(root, 'package.json'));
  require('tsx/cjs');
  globalThis.fetch = async (input) => {
    const file = resolve(
      root,
      'public',
      '.' + new URL(String(input), 'http://local').pathname,
    );
    return { ok: true, status: 200, json: async () => read(file) };
  };
  const bv = require(
    resolve(root, 'packages/engine/src/utils/construction/equipmentBV'),
  );
  const catalogsLoader = require(
    resolve(
      root,
      'packages/engine/src/utils/construction/equipmentBV/catalogLoader',
    ),
  );
  const { TechBase } = require(
    resolve(root, 'packages/engine/src/types/enums/TechBase'),
  );
  const catalogs = require(
    resolve(
      root,
      'packages/engine/src/utils/construction/equipmentBVCatalogData',
    ),
  );
  const { getEquipmentRegistry } = require(
    resolve(root, 'packages/engine/src/services/equipment/EquipmentRegistry'),
  );
  const { getEquipmentLoader } = require(
    resolve(
      root,
      'packages/engine/src/services/equipment/EquipmentLoaderService',
    ),
  );
  const { EquipmentNameResolver } = require(
    resolve(
      root,
      'packages/engine/src/services/conversion/EquipmentNameResolver',
    ),
  );
  const conversion = new EquipmentNameResolver();
  const aliases = require(
    resolve(root, 'packages/engine/src/services/equipment/aliases'),
  );
  const patterns = require(
    resolve(
      root,
      'packages/engine/src/utils/construction/equipmentBV/normalizationPatterns',
    ),
  );
  const { getWeaponData } = require(
    resolve(
      root,
      'packages/engine/src/engine/adapters/CompendiumAdapter.weaponData',
    ),
  );
  const hydration = require(
    resolve(
      root,
      'packages/engine/src/simulation/runner/UnitHydrationCatalogLookup',
    ),
  );
  const printing = require(
    resolve(
      root,
      'packages/engine/src/services/printing/recordsheet/equipmentUtils',
    ),
  );
  const { getEquipmentLookupService } = require(
    resolve(
      root,
      'packages/engine/src/services/equipment/EquipmentLookupService',
    ),
  );
  const { restoreCriticalSlotEquipmentWithDiagnostics } = require(
    resolve(
      root,
      'packages/engine/src/services/units/unitLoaderService/criticalSlotEquipment',
    ),
  );
  const { resolveEquipmentId } = require(
    resolve(
      root,
      'packages/engine/src/services/units/unitLoaderService/equipmentResolution',
    ),
  );
  const registry = getEquipmentRegistry();
  assert.equal(await registry.initialize(), 'ready');
  await getEquipmentLookupService().initialize();
  const loader = getEquipmentLoader();
  // Probe every recorded name and (below) catalog names.
  const names = new Set([
    ...(inputs.names ?? []),
    ...Object.keys(inputs.resolved ?? {}),
  ]);
  for (const name of Object.keys(conversion.getMappings())) names.add(name);
  const generatedAliases = new Map();
  const normalize = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [kind, items] of [
    ['weapon', loader.getAllWeapons()],
    ['ammo', loader.getAllAmmunition()],
    ['electronics', loader.getAllElectronics()],
    ['misc', loader.getAllMiscEquipment()],
  ])
    for (const item of items) {
      names.add(item.id);
      names.add(item.name);
      names.add(normalize(item.name));
      if (kind === 'weapon')
        aliases.addCommonWeaponAliases(
          item.id,
          item.name,
          item,
          generatedAliases,
          normalize,
        );
      if (kind === 'ammo')
        aliases.addAmmunitionAliases(item, generatedAliases, normalize);
      if (kind === 'misc')
        aliases.addMiscEquipmentAliases(item, generatedAliases);
    }
  aliases.addStaticAliasMappings(generatedAliases);
  for (const name of [
    ...generatedAliases.keys(),
    ...Object.keys(catalogs.NAME_MAPPINGS_DATA),
    ...Object.keys(patterns.DIRECT_ALIAS_MAP),
    ...Object.keys(patterns.ABBREVIATION_MAP),
  ])
    names.add(name);
  const weapons = hydration.buildWeaponLookupFromCatalogFiles(
    catalogs.WEAPON_CATALOG_FILES,
  );
  const ammo = hydration.buildAmmoLookupFromCatalogFiles(
    catalogs.AMMUNITION_CATALOG_FILES,
  );
  const shotsAsId = loader
    .getAllAmmunition()
    .map((item) => ({ ...item, shotsPerTon: item.id }));
  const apis = {
    unitLoaderIS: (name) =>
      resolveEquipmentId(name, TechBase.INNER_SPHERE, 'inner_sphere', undefined)
        .equipmentDef?.id,
    unitLoaderClan: (name) =>
      resolveEquipmentId(name, TechBase.CLAN, 'clan', undefined).equipmentDef
        ?.id,
    unitLoaderMixed: (name) =>
      resolveEquipmentId(name, TechBase.INNER_SPHERE, 'mixed', [name])
        .equipmentDef?.id,
    unitLoaderAmmoIS: (name) =>
      restoreCriticalSlotEquipmentWithDiagnostics(
        [],
        [],
        TechBase.INNER_SPHERE,
        'inner_sphere',
        { RIGHT_TORSO: [name] },
      ).equipment[0]?.equipmentId,
    unitLoaderAmmoClan: (name) =>
      restoreCriticalSlotEquipmentWithDiagnostics(
        [],
        [],
        TechBase.CLAN,
        'clan',
        {
          RIGHT_TORSO: [name],
        },
      ).equipment[0]?.equipmentId,
    normalizer: (name) => {
      const id = bv.normalizeEquipmentId(name);
      return catalogsLoader.loadCatalogForEquipmentId(name).has(id) ? id : null;
    },
    equipment: (name) => bv.getEquipmentEntry(name)?.id,
    ammunition: (name) => bv.getAmmunitionEntry(name)?.id,
    physicalAmmo: (name) => bv.getAmmunitionWeightEntry(name)?.id,
    registry: (name) => registry.lookup(name).equipment?.id,
    conversion: (name) => conversion.resolve(name, name).equipmentId,
    conversionIS: (name) =>
      conversion.resolve(name, name, TechBase.INNER_SPHERE).equipmentId,
    conversionClan: (name) =>
      conversion.resolve(name, name, TechBase.CLAN).equipmentId,
    compendium: (name) => getWeaponData(name)?.id,
    hydrationWeapon: (name) => weapons(name)?.id,
    hydrationAmmo: (name) => ammo(name)?.id,
    printingWeapon: (name) =>
      printing.lookupWeapon(loader.getAllWeapons(), name)?.id,
    printingWeaponExact: (name) =>
      printing.lookupWeapon(loader.getAllWeapons(), name, undefined, false)?.id,
    printingWeaponId: (name) =>
      printing.lookupWeapon(loader.getAllWeapons(), name, name)?.id,
    printingAmmo: (name) => printing.lookupAmmoShots(shotsAsId, name, name),
    printingAmmoShots: (name) =>
      printing.lookupAmmoShots(loader.getAllAmmunition(), name, name),
  };
  const ordered = [...names]
    .filter((name) => typeof name === 'string' && name.trim())
    .sort();
  // Lookups run API by API as before; the snapshot keeps only resolved
  // entries, keyed by name, as { target: [indexes into apis] }. Object keys
  // are strings, so a non-string target (printingAmmoShots' shot counts) is
  // stored as `#<json>`; a 15 -> "15" type change then shows as a shift.
  const results = Object.values(apis).map((lookup) =>
    ordered.map((name) => lookup(name) ?? null),
  );
  const targetKey = (target) =>
    typeof target === 'string' ? target : `#${JSON.stringify(target)}`;
  const resolved = {};
  ordered.forEach((name, i) => {
    const row = {};
    results.forEach((rows, k) => {
      if (rows[i] !== null) (row[targetKey(rows[i])] ??= []).push(k);
    });
    if (Object.keys(row).length) resolved[name] = row;
  });
  const generated = ['weapons', 'ammunition', 'miscellaneous'].flatMap(
    (kind) => {
      const file = resolve(
        root,
        `public/data/equipment/official/${kind}/java-registry.json`,
      );
      return existsSync(file)
        ? read(file).items.map((item) => ({ kind, id: item.id }))
        : [];
    },
  );
  const generatedIds = new Set(generated.map((item) => item.id));
  const provenanceFile = resolve(
    root,
    'scripts/equipment-catalog/provenance.json',
  );
  const identities = new Map(
    existsSync(provenanceFile)
      ? read(provenanceFile).identities.map((row) => [row.id, row.internalName])
      : [],
  );
  const directFailures = [],
    fallbackLeaks = [];
  for (const { kind, id } of generated) {
    const ownApis = [
      'normalizer',
      'equipment',
      'registry',
      'conversion',
      ...(kind === 'weapons'
        ? ['compendium', 'hydrationWeapon', 'printingWeaponId']
        : kind === 'ammunition'
          ? ['ammunition', 'hydrationAmmo', 'printingAmmo']
          : []),
    ];
    for (const api of ownApis) {
      const target = apis[api](id);
      if (target !== id) directFailures.push({ api, id, target });
    }
    const native = identities.get(id) ?? id;
    if (
      kind === 'weapons' &&
      apis.printingWeapon(native) === id &&
      apis.printingWeaponExact(native) !== id
    )
      directFailures.push({
        api: 'printingWeaponExact',
        id,
        name: native,
        target: apis.printingWeaponExact(native),
      });
    for (const name of [
      `1-${id}`,
      `clan-${id}`,
      `similar ${id}`,
      `clan-${native}`,
      `CL${native}`,
    ]) {
      for (const [api, lookup] of Object.entries(apis)) {
        const target = lookup(name);
        if (
          generatedIds.has(target) &&
          catalogs.resolveRegistryId?.(name) !== target
        )
          fallbackLeaks.push({ api, name, target });
      }
      for (const target of registry.lookup(name).alternateIds ?? [])
        if (generatedIds.has(target))
          fallbackLeaks.push({ api: 'findSimilar', name, target });
    }
  }
  // Synthetic registry responses exercise boundaries that real catalog names
  // alone cannot cover, including the Missing Special Ammo regression.
  const service = getEquipmentLookupService();
  const originals = [service.getById, service.getAllEquipment, registry.lookup];
  const categoryFailures = [];
  try {
    for (const [name, candidate] of [
      ['Missing Special Ammo', originals[0].call(service, 'medium-laser')],
      [
        'Missing Special Weapon',
        service
          .getAllEquipment()
          .find((item) => item.category === 'Ammunition'),
      ],
      ...generated.map(({ id }) => [
        'Missing Special Weapon',
        originals[0].call(service, id),
      ]),
    ]) {
      assert(candidate, `Missing category probe candidate: ${name}`);
      service.getById = (id) =>
        name.endsWith('Ammo') || id === candidate.id ? candidate : undefined;
      service.getAllEquipment = () => [candidate];
      registry.lookup = () => ({ found: true, equipment: candidate });
      for (const api of ['unitLoaderIS', 'unitLoaderClan', 'unitLoaderMixed']) {
        const target = apis[api](name);
        if (target)
          categoryFailures.push({ api, name, candidate: candidate.id, target });
      }
    }
  } finally {
    [service.getById, service.getAllEquipment, registry.lookup] = originals;
  }
  return {
    apis: Object.keys(apis),
    resolved,
    directFailures,
    fallbackLeaks,
    categoryFailures,
  };
}

// Target of (api, name) in a capture or recording, or undefined if unresolved.
const targetOf = (snapshot, api, name) =>
  Object.entries(snapshot.resolved[name] ?? {}).find(([, used]) =>
    used.includes(snapshot.apis.indexOf(api)),
  )?.[0];

// Every (api, name) pair of a capture or recording, with its target.
function* pairs({ apis, resolved }) {
  for (const [name, row] of Object.entries(resolved))
    for (const [target, used] of Object.entries(row))
      for (const k of used) yield { api: apis[k], name, target };
}

// Rewrite resolution-before.json from the current tree and print each changed
// pair. A name that stops resolving stays probed.
async function record(file) {
  const before = readResolutionBaseline(file);
  const after = await capture(process.cwd(), before);
  for (const { api, name, target } of pairs(before)) {
    const now = targetOf(after, api, name);
    if (now !== target) console.log(`${api} ${name}: ${target} -> ${now}`);
  }
  for (const { api, name, target } of pairs(after))
    if (targetOf(before, api, name) === undefined)
      console.log(`${api} ${name}: new -> ${target}`);
  const unresolved = new Set(
    [...before.names, ...Object.keys(before.resolved)].filter(
      (name) => !(name in after.resolved),
    ),
  );
  writeFileSync(file, formatResolutionBaseline(after, unresolved));
}

if (process.argv.includes('--record')) {
  await record(resolve(here, 'resolution-before.json'));
} else if (process.argv.includes('--capture')) {
  const output = resolve(option('--output'));
  const snapshot = await capture(
    resolve(option('--root')),
    readResolutionBaseline(option('--inputs')),
  );
  writeFileSync(output, JSON.stringify(snapshot) + '\n');
} else {
  // Pinned MegaMek 48fcb2f64 native identity constructors.
  const parityInfantryAndBA = [
    [
      'aa-weapon-mk.-1,-light',
      'aa-weapon-mk-1-light-registry',
      0.7,
      0.005,
      0,
      'BOTH',
    ],
    [
      'aa-weapon-mk.-2,-man-portable',
      'aa-weapon-mk-2-man-portable-registry',
      4.14,
      0.035,
      0,
      'BOTH',
    ],
    [
      'auto-pistol-m&g',
      'auto-pistol-m-g-registry',
      0.16,
      0.00065,
      0,
      'INNER_SPHERE',
    ],
    [
      'gauss-rifle,-light-david',
      'gauss-rifle-light-david-registry',
      4.01,
      0.018,
      0,
      'INNER_SPHERE',
    ],
    [
      'laser-rifle-er-[sunbeam-starfire]',
      'laser-rifle-er-sunbeam-starfire-registry',
      2.01,
      0.005,
      0,
      'INNER_SPHERE',
    ],
    [
      'needler,-support-firedrake',
      'needler-support-firedrake-registry',
      6.13,
      0.025,
      0,
      'INNER_SPHERE',
    ],
    [
      'needler-rifle-m&g-flechette',
      'needler-rifle-m-g-flechette-registry',
      0.1,
      0.0015,
      0,
      'BOTH',
    ],
    [
      'pistol-sternsnacht-heavy-[claymore]',
      'pistol-sternsnacht-heavy-claymore-registry',
      0.08,
      0.0025,
      0,
      'INNER_SPHERE',
    ],
    [
      'pulse-laser-rifle-is',
      'pulse-laser-rifle-inner-sphere-registry',
      0.76,
      0.005,
      0,
      'BOTH',
    ],
    [
      'rifle-m&g-g-150',
      'rifle-m-g-g-150-registry',
      1.64,
      0.0035,
      0,
      'INNER_SPHERE',
    ],
    [
      'support-laser-er,-is',
      'support-laser-er-is-registry',
      8.21,
      0.11,
      0,
      'INNER_SPHERE',
    ],
    [
      'support-laser-er,-semi-portable',
      'support-laser-er-semi-portable-registry',
      5.02,
      0.025,
      0,
      'CLAN',
    ],
    [
      'support-laser-er-heavy,-clan',
      'support-laser-er-heavy-clan-registry',
      18.52,
      0.24,
      0,
      'CLAN',
    ],
    ['isbalightactiveprobe', 'active-probe-light', 0, 0.25, 2, 'INNER_SPHERE'],
  ];
  for (const [
    input,
    id,
    battleValue,
    weight,
    criticalSlots,
    techBase,
  ] of parityInfantryAndBA) {
    test(`resolves ${input} to its pinned identity`, () => {
      const require = createRequire(resolve(process.cwd(), 'package.json'));
      require('tsx/cjs');
      const { getEquipmentEntry, resolveAmmoBV } = require(
        resolve(
          process.cwd(),
          'packages/engine/src/utils/construction/equipmentBV',
        ),
      );
      for (const name of [input, input.toUpperCase()]) {
        const entry = getEquipmentEntry(name);
        assert.ok(entry, name);
        assert.deepEqual(
          {
            id: entry.id,
            battleValue: entry.battleValue,
            weight: entry.weight,
            criticalSlots: entry.criticalSlots,
            techBase: entry.techBase,
          },
          { id, battleValue, weight, criticalSlots, techBase },
          name,
        );
        assert.equal(
          resolveAmmoBV(name).resolved,
          false,
          `${name} is not ammunition`,
        );
      }
    });
  }
  test('the light active probe keeps its pinned values and rules level', () => {
    const data = read(
      resolve(
        process.cwd(),
        'public/data/equipment/official/electronics/active-probe.json',
      ),
    );
    const item = data.items.find((item) => item.id === 'active-probe-light');
    assert.deepEqual(
      {
        weight: item.weight,
        criticalSlots: item.criticalSlots,
        battleValue: item.battleValue,
        rulesLevel: item.rulesLevel,
        introductionYear: item.introductionYear,
      },
      {
        weight: 0.25,
        criticalSlots: 2,
        battleValue: 0,
        rulesLevel: 'STANDARD',
        introductionYear: 3050,
      },
      'MiscType.java:10941-10965 at 48fcb2f64',
    );
  });

  test('every previously resolved catalog/native input retains its API identity', async (t) => {
    const beforeFile =
      process.env.CATALOG_RESOLUTION_BEFORE ??
      resolve(here, 'resolution-before.json');
    const before = readResolutionBaseline(beforeFile);
    // The unit loader strips the pod (OMNIPOD) and rear markers from a critical-slot token
    // before lookup, as Java MtfFile.java:1010-1020 does, so a pod-mounted form
    // must find its bare name's item.
    const require = createRequire(resolve(process.cwd(), 'package.json'));
    require('tsx/cjs');
    const { parseCriticalSlotToken } = require(
      resolve(
        process.cwd(),
        'packages/engine/src/services/units/unitLoaderService/equipmentResolution',
      ),
    );
    const bareName = (name) => parseCriticalSlotToken(name).lookupToken;
    const file =
      process.env.CATALOG_RESOLUTION_AFTER ??
      resolve(tmpdir(), `catalog-resolution-${process.pid}.json`);
    if (!process.env.CATALOG_RESOLUTION_AFTER)
      t.after(() => {
        for (const path of [file, file.slice(0, -5) + '-shifts.json'])
          if (existsSync(path)) unlinkSync(path);
      });
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(import.meta.url),
        '--capture',
        '--root',
        process.cwd(),
        '--inputs',
        beforeFile,
        '--output',
        file,
      ],
      { encoding: 'utf8', maxBuffer: 20e6, windowsHide: true },
    );
    assert.equal(result.status, 0, result.stderr);
    const after = read(file);
    await t.test(
      'five native IS aliases retain their existing unitLoaderClan identities',
      () => {
        // Older behaviour, not MegaMek's: there ISMG is the machine
        // gun of both sides and the others are Inner Sphere items on every
        // unit. No export writes these names.
        for (const [name, expectedId] of [
          ['ISArrowIVSystem', 'clan-arrow-iv-launcher'],
          ['ISLBXAC10Prototype', 'clan-lb-10-x-ac'],
          ['ISLightMG', 'clan-light-machine-gun'],
          ['ISMG', 'clan-machine-gun'],
          ['ISMediumPulseLaserPrototype', 'clan-medium-pulse-laser'],
        ]) {
          assert.equal(
            targetOf(before, 'unitLoaderClan', name),
            expectedId,
            name,
          );
          assert.equal(
            targetOf(after, 'unitLoaderClan', name),
            expectedId,
            name,
          );
        }
      },
    );
    assert.deepEqual(
      after.directFailures,
      [],
      'Every generated id resolves exactly',
    );
    assert.deepEqual(
      after.fallbackLeaks,
      [],
      'Generated entries never join fallback candidates',
    );
    assert.deepEqual(
      after.categoryFailures,
      [],
      'Registry recovery preserves category and generated-entry boundaries',
    );
    const shifts = [],
      gains = {};
    const check = (api, name, oldTarget, newTarget) => {
      if (newTarget !== oldTarget)
        shifts.push({ api, name, oldTarget, newTarget });
    };
    for (const { api, name, target } of pairs(before))
      check(api, name, target, targetOf(after, api, name) ?? null);
    for (const { api, name, target } of pairs(after)) {
      if (targetOf(before, api, name) !== undefined) continue;
      // Pod and rear markers are stripped in critical-slot lookup, so a newly
      // resolved marked slot is checked against its bare name's recorded
      // target, not counted as a gain.
      const bare = api.startsWith('unitLoaderAmmo')
        ? targetOf(before, api, bareName(name))
        : undefined;
      if (bare !== undefined) check(api, name, bare, target);
      else gains[api] = (gains[api] ?? 0) + 1;
    }
    writeFileSync(
      file.replace(/\.json$/, '-shifts.json'),
      JSON.stringify({ shifts, gains }, null, 2) + '\n',
    );
    // "MRM-n" is a launcher name, never an ammunition bin (ISMRM1.java to
    // ISMRM5.java:57-63; AmmoType.java:15093-15236).
    for (const n of [1, 2, 3, 4, 5])
      for (const api of ['unitLoaderAmmoIS', 'unitLoaderAmmoClan'])
        assert.equal(targetOf(after, api, `MRM-${n}`), undefined, `MRM-${n}`);
    // A weapon name cannot take an AmmoType bin as its equipment entry: it is
    // the gun of that name (CLRAC10.java, CLRAC20.java).
    for (const [name, gun] of [
      ['CLRotaryAC10', 'clan-rac-10'],
      ['CLRotaryAC20', 'clan-rac-20'],
    ])
      assert.equal(targetOf(after, 'equipment', name), gun, name);
    for (const name of [
      'IS LB 2-X AC Ammo',
      'IS LB 5-X AC Ammo',
      'IS LB 5-X Cluster Ammo',
    ])
      for (const api of ['unitLoaderAmmoIS', 'unitLoaderAmmoClan']) {
        assert.equal(
          targetOf(after, api, `${name} (OMNIPOD)`),
          targetOf(after, api, name),
          `${api} ${name} (OMNIPOD) follows its bare form`,
        );
        assert.ok(
          targetOf(before, api, `${name} (OMNIPOD)`) !== undefined,
          `${api} ${name} (OMNIPOD) is guarded by the recording, not a gain`,
        );
      }
    const line = ({ api, name, oldTarget, newTarget }) =>
      `${api} ${name}: ${oldTarget} -> ${newTarget}`;
    const found = new Set(shifts.map(line));
    const intended = new Set(
      INTENDED_SHIFTS.flatMap(({ rows }) =>
        rows.flatMap(([name, oldTarget, newTarget, apis]) =>
          apis.map((api) => line({ api, name, oldTarget, newTarget })),
        ),
      ),
    );
    assert.deepEqual(
      [...found].filter((shift) => !intended.has(shift)),
      [],
      'A recorded name finds another item; an intended change needs an entry with its reason in INTENDED_SHIFTS',
    );
    assert.deepEqual(
      [...intended].filter((shift) => !found.has(shift)),
      [],
      'INTENDED_SHIFTS lists a change that no longer occurs; remove it',
    );
  });
}
