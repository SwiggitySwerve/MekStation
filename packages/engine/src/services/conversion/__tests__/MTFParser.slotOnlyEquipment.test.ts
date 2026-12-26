import { MTFExportService } from '../MTFExportService';
import { MTFParserService } from '../MTFParserService';
import { withRequiredMtfLines } from './MTFParser.test-helpers';

const parse = (slots: string, weapons = '', mass = 80) =>
  new MTFParserService().parse(
    withRequiredMtfLines(
      `chassis:Slot test\nmodel:Native\nConfig:Biped\ntechbase:Inner Sphere\nmass:${mass}\nWeapons:0\n${weapons}\n\n${slots}`,
    ),
  );

// MegaMek 48fcb2f64 MtfFile.java:550-551,1224-1235,1735-1737.
it('round-trips unlocated controls outside Weapons and the critical grid', () => {
  const parser = new MTFParserService();
  const { unit } = parser.parse(
    withRequiredMtfLines(
      'chassis:Test\nmodel:Controls\nConfig:Biped\ntechbase:Inner Sphere\nmass:30\nnocrit:SmartRoboticControlSystem:None\nnocrit:CLCASE:RT\nnocrit:SmartRoboticControlSystem\nWeapons:0',
    ),
  );
  const mount = { id: 'smartroboticcontrolsystem', location: 'Unallocated' };
  expect(unit?.equipment).toEqual([mount, mount]);
  if (!unit) throw new Error('MTF did not parse');
  const exported = new MTFExportService().export(unit);
  expect(exported.errors).toEqual([]);
  expect(exported.content).toContain('Weapons:0');
  expect(
    exported.content?.match(/^nocrit:SmartRoboticControlSystem:None$/gm),
  ).toHaveLength(2);
  expect(parser.parse(exported.content ?? '').unit?.equipment).toEqual(
    unit.equipment,
  );
});

// Original left-torso sections, mm-data 50f7efe, meks/3075/Kiso KR4/KR5.
it.each([
  ['K-3N-KR4 ConstructionMech', 'Rock Cutter', 'rock-cutter', 7, 5],
  ['K-3N-KR5 ConstructionMech', 'Backhoe', 'backhoe', 6, 6],
] as const)(
  'retains sized communications before the Kiso %s tool',
  (model, token, id, start, count) => {
    const slots = [
      ...(start === 7 ? ['Heat Sink'] : []),
      ...Array<string>(3).fill('Communications Equipment:SIZE:3.0'),
      ...Array<string>(3).fill('Lift Hoist/Arresting Hoist'),
      ...Array<string>(count).fill(token),
    ];
    const result = new MTFParserService().parse(
      withRequiredMtfLines(
        `chassis:Kiso\nmodel:${model}\nConfig:Quad\ntechbase:Inner Sphere\nmass:100\nWeapons:0\n\nLeft Torso:\n${slots.join('\n')}`,
      ),
    );
    expect(result.unit?.criticalSlots.LEFT_TORSO).toEqual(slots);
    expect(result.unit?.equipment).toEqual([
      {
        id,
        location: 'LEFT_TORSO',
        slots: Array.from({ length: count }, (_, i) => start + i),
      },
    ]);
  },
);

// meks/Golden Century/Night Hawk NTK-2Q-EC.mtf: listed once, mounted once.
it('reads a listed prototype laser and its slot as one mount', () => {
  const { unit } = parse(
    'Left Arm:\nCLERMediumLaserPrototype',
    'Prototype ER Medium Laser (CP), Left Arm',
  );
  expect(unit?.equipment).toHaveLength(1);
});

it('loads one complete Cudgel Mace from criticals with no summary', () => {
  expect(
    parse(`Left Arm:\n${Array(8).fill('Mace').join('\n')}`).unit?.equipment,
  ).toEqual([
    { id: 'mace', location: 'LEFT_ARM', slots: [0, 1, 2, 3, 4, 5, 6, 7] },
  ]);
});

it('keeps repeated shields, qualifiers and an ordinary unlisted weapon', () => {
  const result = parse(
    `Left Arm:\n${Array(6).fill('ISSmallShield (R) (OMNIPOD) (ARMORED)').join('\n')}\nRight Arm:\nISMediumLaser`,
  );
  expect(result.unit?.equipment).toEqual([
    {
      id: 'smallshield',
      location: 'LEFT_ARM',
      slots: [0, 1, 2],
      isRearMounted: true,
      isOmniPodMounted: true,
    },
    {
      id: 'smallshield',
      location: 'LEFT_ARM',
      slots: [3, 4, 5],
      isRearMounted: true,
      isOmniPodMounted: true,
    },
    { id: 'medium-laser', location: 'RIGHT_ARM', slots: [0] },
  ]);
});

it('reserves listed multiplicity and preserves unrelated summary fields', () => {
  const result = parse(
    `Left Arm:\n${Array(8).fill('Mace').join('\n')}`,
    'Mace, Left Arm',
    40,
  );
  expect(result.unit?.equipment).toEqual([
    { id: 'mace', location: 'LEFT_ARM' },
    { id: 'mace', location: 'LEFT_ARM', slots: [4, 5, 6, 7] },
  ]);
});

it('joins a slot-only split weapon through the canonical adjacency owner', () => {
  const result = parse(
    `Left Arm:\n${Array(6).fill('ISAC20').join('\n')}\nLeft Torso:\n${Array(4).fill('ISAC20').join('\n')}`,
  );
  expect(result.unit?.equipment).toEqual([
    { id: 'ac-20', location: 'LEFT_ARM', slots: [0, 1, 2, 3, 4, 5] },
  ]);
});

it('retains unknown and incomplete critical entries without inventing mounts', () => {
  const result = parse('Left Arm:\nMystery Cannon\nMace');
  expect(result.unit?.equipment).toEqual([]);
  expect(result.unit?.criticalSlots.LEFT_ARM.slice(0, 2)).toEqual([
    'Mystery Cannon',
    'Mace',
  ]);
  expect(result.warnings.join(' ')).toMatch(/incomplete.*mace/i);
});

it('reserves Clan summary aliases and both locations of a split summary', () => {
  const clan = new MTFParserService().parse(
    withRequiredMtfLines(
      'chassis:Clan\nmass:50\ntechbase:Clan\nWeapons:1\nER Medium Laser, Left Arm\n\nLeft Arm:\nCLERMediumLaser',
    ),
  );
  expect(clan.unit?.equipment).toEqual([
    { id: 'er-medium-laser', location: 'LEFT_ARM' },
  ]);
  expect(
    parse(
      `Left Arm:\n${Array(6).fill('ISAC20').join('\n')}\nLeft Torso:\n${Array(4).fill('ISAC20').join('\n')}`,
      'AC/20, Left Torso',
    ).unit?.equipment,
  ).toEqual([{ id: 'ac-20', location: 'LEFT_TORSO' }]);
});

// As in the Night Gyr T: the list names the torso that holds one of the nine.
it('gives a split weapon the slots of the location its list names', () => {
  expect(
    parse(
      `Right Torso:\nCLLBXAC20\nClan LB 20-X AC Ammo\n\nRight Arm:\n${Array(8).fill('CLLBXAC20').join('\n')}`,
      'LB 20-X AC, Right Torso',
    ).unit?.equipment,
  ).toEqual([{ id: 'clan-lb-20-x-ac', location: 'RIGHT_TORSO', slots: [0] }]);
});

// ISSRM4OS.java:50, CLStreakSRM4OS.java:62: battle armor and both technologies
// have a launcher of the same name; the critical slot says which one it is.
it.each([
  ['SRM 4 (OS)', 'ISSRM4OS', 'issrm4os-registry', { slots: [0] }],
  [
    'Streak SRM 2 (OS)',
    'ISStreakSRM2OS',
    'isstreaksrm2os-registry',
    { slots: [0] },
  ],
  ['Streak SRM 4 (OS)', 'CLStreakSRM4 (OS)', 'streaksrm4-os', { slots: [0] }],
  [
    'Streak SRM 2 (I-OS)',
    'CLStreakSRM2 (IOS)',
    'streaksrm2-ios',
    { slots: [0] },
  ],
])(
  'takes the one-shot launcher %s from its slot %s',
  (name, slot, id, slots) => {
    expect(
      parse(`Left Arm:\n${slot}`, `${name}, Left Arm`).unit?.equipment,
    ).toEqual([{ id, location: 'LEFT_ARM', ...slots }]);
  },
);

it('does not classify shared-id ammunition as another weapon', () => {
  const result = parse('Left Arm:\nCLStreakSRM4\nClan Ammo Streak SRM-4');
  expect(result.unit?.equipment).toEqual([
    { id: 'clan-streak-srm-4', location: 'LEFT_ARM', slots: [0] },
  ]);
});

it('keeps cold-parser artillery and apostrophized mortar summary aliases', () => {
  expect(
    parse(
      `Left Arm:\n${Array(10).fill('CLArrowIV').join('\n')}\nLeft Torso:\nCLArrowIV\nCLArrowIV`,
      'Arrow IV, Left Torso',
    ).unit?.equipment,
  ).toEqual([{ id: 'arrow-iv', location: 'LEFT_TORSO' }]);
  expect(
    parse(
      'Left Arm:\nClan Mech Mortar-8\nClan Mech Mortar-8\nClan Mech Mortar-8',
      "'Mech Mortar 8, Left Arm",
    ).unit?.equipment,
  ).toEqual([
    {
      id: 'clan-mech-mortar-8-registry',
      location: 'LEFT_ARM',
      slots: [0, 1, 2],
    },
  ]);
});
