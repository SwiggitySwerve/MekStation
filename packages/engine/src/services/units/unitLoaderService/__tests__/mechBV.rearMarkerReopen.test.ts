import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importMTFDefinition } from '@/services/units/importMTFDefinition';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { Era } from '@/types/temporal/Era';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const loader = new UnitLoaderService();
function save(state: UnitState) {
  return serializeCustomUnitState(state, {
    id: 'marker-test',
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
}

function reopen(state: UnitState): UnitState {
  return loader.mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(save(state)))),
    false,
  );
}

function bvInput(state: UnitState) {
  return buildEditableMechBVInput(
    projectEditableMech(
      buildEditableMechProjectionInput(state),
      Math.floor(state.engineRating / state.tonnage),
    ),
  );
}

function measure(state: UnitState) {
  const input = bvInput(state);
  return {
    bv: calculateUnitBV(input, input.id).bv,
    rear: state.equipment
      .filter((e) => e.isRearMounted)
      .map((e) => e.equipmentId)
      .sort(),
  };
}

// HBK-4G variants. MegaMek's MTF weapon list does not carry the marker.
// The individual critical cells do (MtfFile.java:1014-1021,1052,1132-1134 at 48fcb2f64).
function mtf(
  model: string,
  right: string[],
  left: string[],
  weapons: string[],
  mixed: boolean,
) {
  const arm = [
    'Shoulder',
    'Upper Arm Actuator',
    'Lower Arm Actuator',
    'Hand Actuator',
    'Medium Laser',
  ];
  const leg = [
    'Hip',
    'Upper Leg Actuator',
    'Lower Leg Actuator',
    'Foot Actuator',
    'Heat Sink',
    'Heat Sink',
  ];
  const engine = Array<string>(3).fill('Fusion Engine');
  const grid = {
    'Left Arm': arm,
    'Right Arm': arm,
    'Left Torso': left,
    'Right Torso': right,
    'Center Torso': [
      ...engine,
      'Gyro',
      'Gyro',
      'Gyro',
      'Gyro',
      ...engine,
      'Heat Sink',
    ],
    Head: [
      'Life Support',
      'Sensors',
      'Cockpit',
      'Small Laser',
      'Sensors',
      'Life Support',
    ],
    'Left Leg': leg,
    'Right Leg': leg,
  };
  return [
    'chassis:Hunchback',
    'model:4G ' + model,
    'Config:Biped',
    'techbase:' + (mixed ? 'Mixed (IS Chassis)' : 'Inner Sphere'),
    'era:2572',
    'rules level:' + (mixed ? '3' : '1'),
    'mass:50',
    'engine:200 Fusion Engine',
    'structure:IS Standard',
    'myomer:Standard',
    'heat sinks:13 Single',
    'walk mp:4',
    'jump mp:0',
    'armor:Standard(Inner Sphere)',
    'LA armor:16',
    'RA armor:16',
    'LT armor:20',
    'RT armor:20',
    'CT armor:26',
    'HD armor:9',
    'LL armor:20',
    'RL armor:20',
    'RTL armor:4',
    'RTR armor:4',
    'RTC armor:5',
    '',
    'Weapons:' + (3 + weapons.length),
    'Medium Laser, Left Arm',
    'Medium Laser, Right Arm',
    'Small Laser, Head',
    ...weapons,
    ...Object.entries(grid).flatMap(([location, slots]) => [
      '',
      location + ':',
      ...slots,
      ...Array<string>(12 - slots.length).fill('-Empty-'),
    ]),
    '',
  ].join('\n');
}

async function loadMTF(source: string) {
  const imported = await importMTFDefinition(source);
  if (!imported.success) throw new Error(imported.error.message);
  const { definition } = imported.data;
  return loader.mapToUnitState(
    parseUnit(definition),
    false,
    definition.sourceDefinition,
  );
}

async function expectStable(source: string, bv: number, rear: string[]) {
  const first = await loadMTF(source);
  const second = reopen(first);
  const expected = { bv, rear };
  const legacy = reopenWithoutFacing(first);
  expect(
    [first, second, reopen(second), legacy, reopen(legacy)].map(measure),
  ).toEqual([expected, expected, expected, expected, expected]);
}

const isLaser = 'ISERMediumLaser';
const clanLaser = 'CLERMediumLaser';
const isRear = isLaser + ' (R)';
const clanRear = clanLaser + ' (R)';

function laserDesign(model: string, a: string, b: string, large: boolean) {
  return mtf(
    model,
    [a, b, ...Array<string>(4).fill('Heat Sink')],
    large ? ['ISLargeLaser', 'ISLargeLaser'] : [],
    [
      ...(large ? ['Large Laser, Left Torso'] : []),
      'ER Medium Laser, Right Torso',
      'ER Medium Laser, Right Torso',
    ],
    true,
  );
}

// Pinned calculateBattleValue(true, true) on each generated MTF. The extra
// laser changes which side wins the front/rear comparison (48fcb2f64,
// MekBVCalculator.java:385-398 and BVCalculator.java:690-699).
it.each([
  ['mx-clanrear', isLaser, clanRear, false, 979, 'clan-er-medium-laser'],
  ['mx-clanrear-first', clanRear, isLaser, false, 979, 'clan-er-medium-laser'],
  ['mx-isrear', clanLaser, isRear, false, 984, 'er-medium-laser'],
  ['mx-isrear-first', isRear, clanLaser, false, 984, 'er-medium-laser'],
  ['mx-clanrear-ll', isLaser, clanRear, true, 1040, 'clan-er-medium-laser'],
  ['mx-isrear-ll', clanLaser, isRear, true, 1100, 'er-medium-laser'],
] as const)(
  'preserves mixed-tech rear identity through two saves of %s',
  async (name, a, b, large, bv, rear) => {
    await expectStable(laserDesign(name, a, b, large), bv, [rear]);
  },
);

// ISImprovedNarc.java:56-70 (48fcb2f64) names the three-slot iNarc.
it.each([
  ['narc-front', false, false, 910],
  ['narc-rear', true, false, 905],
  ['narc-pair', true, true, 922],
] as const)(
  'keeps the native iNarc and Narc facings through two saves of %s',
  async (name, rear, pair, bv) => {
    const flag = rear ? ' (R)' : '';
    const source = mtf(
      name,
      [
        ...(pair ? ['ISNarcBeacon', 'ISNarcBeacon'] : []),
        'ISNarcBeacon' + flag,
        'ISNarcBeacon' + flag,
        'ISNarc Pods',
        ...Array<string>(pair ? 3 : 4).fill('Heat Sink'),
      ],
      [...Array<string>(3).fill('ISImprovedNarc' + flag), 'ISiNarc Pods'],
      [
        ...(pair ? ['Narc, Right Torso'] : []),
        'Narc, Right Torso',
        'iNarc, Left Torso',
      ],
      false,
    );
    await expectStable(source, bv, rear ? ['inarc', 'narc'] : []);
  },
);

it('respects explicit rear facing when a saved mount has plain cell names', async () => {
  const state = await loadMTF(
    laserDesign('mx-clanrear-ll', isLaser, clanRear, true),
  );
  const saved = save(state);
  const grid = saved.criticalSlots;
  const slots = grid?.['Right Torso'];
  if (!slots) throw new Error('Missing saved right torso');
  expect(slots[1]).toBe('ER Medium Laser (Clan) (R)');
  const legacy = parseUnit({
    ...saved,
    criticalSlots: {
      ...grid,
      'Right Torso': slots.map((cell, i) =>
        i === 1 ? 'ER Medium Laser (Clan)' : cell,
      ),
    },
  });
  const reopened = loader.mapToUnitState(legacy, false);
  expect(measure(reopened)).toEqual({
    bv: 1040,
    rear: ['clan-er-medium-laser'],
  });
});

it('keeps assigned rear cells when a legacy save defaulted the flag to false', async () => {
  const saved = save(
    await loadMTF(laserDesign('mx-clanrear-ll', isLaser, clanRear, true)),
  );
  const legacy = parseUnit({
    ...saved,
    equipment: saved.equipment.map((item) => ({
      ...item,
      isRearMounted: false,
    })),
  });
  const state = loader.mapToUnitState(legacy, false);
  expect(measure(state).bv).toBe(1040);
  expect(measure(reopen(state)).bv).toBe(1040);
});

function launcherDesign(model: string, cells: string[], names: string[]) {
  return mtf(
    model,
    [...cells, ...Array<string>(4).fill('Heat Sink')],
    ['ISLargeLaser', 'ISLargeLaser'],
    ['Large Laser, Left Torso', ...names.map((name) => name + ', Right Torso')],
    true,
  );
}

function reopenWithoutFacing(state: UnitState) {
  const doc = save(state);
  return loader.mapToUnitState(
    parseUnit({
      ...doc,
      equipment: doc.equipment.map(({ isRearMounted: _, ...item }) => item),
    }),
    false,
  );
}

it('ignores a rear marker on a different type in the assigned slot', async () => {
  const state = await loadMTF(
    laserDesign('mx-clanrear', isLaser, clanRear, false),
  );
  const saved = save(state);
  const cells = saved.criticalSlots?.['Right Torso'];
  if (!cells) throw new Error('Missing assigned cells');
  const legacy = parseUnit({
    ...saved,
    equipment: saved.equipment.map(({ isRearMounted: _, ...item }) => item),
    criticalSlots: {
      ...saved.criticalSlots,
      'Right Torso': cells.map((cell, i) =>
        i === 1 ? 'Small Laser (R)' : cell,
      ),
    },
  });
  const loaded = loader.mapToUnitState(legacy, false);
  const clan = loaded.equipment.find(
    (e) => e.equipmentId === 'clan-er-medium-laser',
  );
  expect(clan?.isRearMounted).toBe(false);
});

// Both sides use the same prototype despite its CL-prefixed native name.
// MegaMek 48fcb2f64, PrototypeRL10.java:55-56,64-66,73 and
// PrototypeRL15.java:55-57,65-67,74. BV measured with calculateBattleValue(true, true).
it.each([
  [10, 1, true, 975],
  [15, 2, true, 976],
  [15, 2, false, 986],
] as const)(
  'keeps the mixed-tech prototype rocket launcher %i facing (slots %i, rear %s)',
  async (size, count, rear, bv) => {
    const name = 'CLRocketLauncher' + size + 'Prototype';
    const source = launcherDesign(
      'mx-rlp' + size + (rear ? '-rear' : '-front'),
      Array<string>(count).fill(name + (rear ? ' (R)' : '')),
      ['Prototype Rocket Launcher ' + size],
    );
    await expectStable(
      source,
      bv,
      rear ? [name.toLowerCase() + '-registry'] : [],
    );
  },
);

// MtfFile.java:1052,1210-1212 resolves the individual native tokens. On a
// mixed chassis the unprefixed SRT 6 and LRT 15 are IS even beside Clan
// launchers with the same display name (48fcb2f64, ISSRT6.java:55-68,
// CLSRT6.java:62-75, ISLRT15.java:56-71 and CLLRT15.java:55-69).
it.each([
  ['mx-lrt-front', false, false, 1114],
  ['mx-lrt-rear', false, true, 1042],
  ['mx-srtpair-front', true, false, 1068],
  ['mx-srtpair-rear', true, true, 1044],
] as const)(
  'keeps the native id, mass, slots and facing of %s',
  async (model, pair, rear, bv) => {
    const name = pair ? 'SRT 6' : 'LRT 15';
    const id = pair ? 'srt-6-registry' : 'lrt-15-registry';
    const source = launcherDesign(
      model,
      [
        ...(pair ? ['CLSRT6'] : []),
        ...Array<string>(pair ? 2 : 3).fill(name + (rear ? ' (R)' : '')),
      ],
      pair ? [name, name] : [name],
    );
    const first = await loadMTF(source);
    const second = reopen(first);
    const legacy = reopenWithoutFacing(first);
    for (const state of [
      first,
      second,
      reopen(second),
      legacy,
      reopen(legacy),
    ]) {
      const relevant = state.equipment.filter((item) =>
        /^[sl]rt/.test(item.equipmentId),
      );
      expect(relevant).toHaveLength(pair ? 2 : 1);
      expect(relevant).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            equipmentId: id,
            weight: pair ? 3 : 7,
            slots: pair ? [1, 2] : [0, 1, 2],
          }),
          ...(pair
            ? [
                expect.objectContaining({
                  equipmentId: 'srt6',
                  weight: 1.5,
                  slots: [0],
                }),
              ]
            : []),
        ]),
      );
      expect(measure(state)).toEqual({ bv, rear: rear ? [id] : [] });
    }
  },
);

// Both LRT 15 variants use the same display name. Each has its own BV,
// footprint and native identity (ISLRT15.java:56-71, CLLRT15.java:55-69).
it.each([
  ['Clan', ' (R)', '', 1154, 'lrtorpedo15'],
  ['IS', '', ' (R)', 1170, 'lrt-15-registry'],
  ['Clan turret', ' (T)', '', 1246, ''],
  ['IS turret', '', ' (T)', 1246, ''],
] as const)(
  'preserves a marked %s LRT beside its other-tech twin',
  async (model, clanFlag, isFlag, bv, rearId) => {
    const source = launcherDesign(
      'mx-lrtpair-' + model,
      [
        ...Array<string>(2).fill('CLLRT15' + clanFlag),
        ...Array<string>(3).fill('LRT 15' + isFlag),
      ],
      ['LRT 15', 'LRT 15'],
    );
    await expectStable(source, bv, rearId ? [rearId] : []);
    const original = await loadMTF(source);
    for (const state of [original, reopen(original)]) {
      const saved = save(state);
      const cells = saved.criticalSlots?.['Right Torso'] ?? [];
      expect(cells.slice(0, 5)).toEqual([
        ...Array<string>(2).fill('Clan LRT 15' + clanFlag),
        ...Array<string>(3).fill('LRT 15' + isFlag),
      ]);
    }
  },
);

it('preserves the edited Clan facing before saving a mixed LRT pair', async () => {
  const first = await loadMTF(
    launcherDesign(
      'mx-lrtpair-edit',
      ['CLLRT15', 'CLLRT15', 'LRT 15', 'LRT 15', 'LRT 15'],
      ['LRT 15', 'LRT 15'],
    ),
  );
  const edited = {
    ...first,
    equipment: first.equipment.map((item) =>
      item.equipmentId === 'lrtorpedo15'
        ? { ...item, isRearMounted: true }
        : item,
    ),
  };
  expect(bvInput(edited).criticalSlots?.RIGHT_TORSO?.slice(0, 2)).toEqual([
    'Clan LRT 15 (R)',
    'Clan LRT 15 (R)',
  ]);
  for (const state of [edited, reopen(edited)]) {
    expect(measure(state)).toEqual({ bv: 1154, rear: ['lrtorpedo15'] });
  }
});

function loadStock(file: string) {
  const json = JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', file + '.json'),
      'utf8',
    ),
  );
  return loader.mapToUnitState(parseUnit(json), true);
}

// Preserve a Java-readable Clan identity when the display name alone
// would select IS on a mixed chassis (48fcb2f64, CLLRT5.java:56-59,
// CLHeavyMG.java:59-60 and CLLightMGA.java:68-69). mm-data 50f7efef,
// Cephalus U.mtf:113, Black Lanner I.mtf:111-113, Scarecrow UCU-F4.mtf:90,104.
it.each([
  ['5-civil-war/standard/Cephalus U', 'Clan LRT 5', 1],
  ['6-dark-age/advanced/Black Lanner I', 'Clan Heavy Machine Gun', 3],
  ['6-dark-age/standard/Scarecrow UCU-F4', 'Clan Light Machine Gun Array', 2],
] as const)('writes qualified critical names for %s', (file, name, count) => {
  const first = loadStock(file);
  for (const state of [first, reopen(first)]) {
    const cells = Object.values(save(state).criticalSlots ?? {}).flat();
    expect(cells.filter((text) => text === name)).toHaveLength(count);
  }
});

// mm-data 50f7efef, Flashman FLS-10E.mtf:102-103 and Mad Cat Mk IV PR
// RISC.mtf:102-103,116-117. Each matching pair has just one rear mount.
// Totals from calculateBattleValue(true, true) at 48fcb2f64.
it.each([
  ['6-dark-age/experimental/Flashman FLS-10E', 3349],
  ['6-dark-age/standard/Mad Cat Mk IV PR RISC', 2876],
] as const)('reserves the rear Clan copy once on %s', (file, bv) => {
  const first = loadStock(file);
  expect([measure(first).bv, measure(reopen(first)).bv]).toEqual([bv, bv]);
});

// mm-data 50f7efef, Linebacker C.mtf:113-114 and Kiso K-3N-KRHQ
// CommandMech.mtf:93-95. Only the last gun faces rear. With equal totals,
// inspect each term (MegaMek 48fcb2f64, BVCalculator.java:690-699).
it.each([
  ['4-clan-invasion/advanced/Linebacker C', [5, 2.5], [2, 3]],
  [
    '3-succession-wars/standard/Kiso K-3N-KRHQ CommandMech',
    [5, 5, 2.5],
    [2, 3, 4],
  ],
] as const)(
  'costs the actual rear gun before and after saving %s',
  (file, expected, slots) => {
    const first = loadStock(file);
    const legacy = reopenWithoutFacing(first);
    for (const state of [first, reopen(first), legacy, reopen(legacy)]) {
      const isGun = /^(clan-)?machine-gun$/;
      const guns = state.equipment.filter((item) =>
        isGun.test(item.equipmentId),
      );
      expect(guns.map((gun) => gun.slots?.[0])).toEqual(slots);
      expect(guns.map((gun) => gun.isRearMounted)).toEqual(
        slots.map((_, i) => i === slots.length - 1),
      );
      const input = bvInput(state);
      const mounts = calculateUnitBV(input, input.id).breakdown?.weaponMountBV;
      expect(
        mounts?.filter((m) => isGun.test(m.name)).map((m) => m.bv),
      ).toEqual(expected);
    }
  },
);
