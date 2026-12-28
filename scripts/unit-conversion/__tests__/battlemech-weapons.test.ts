/**
 * Equipment from the weapon list and the critical slots.
 */
import { mtfUnit } from './helpers';

function repeat(count: number, ...lines: readonly string[]): string[] {
  return Array.from({ length: count }, () => lines).flat();
}

describe('BattleMech equipment', () => {
  function equip(
    sections: readonly string[],
    {
      weapons = [],
      mass = 80,
      config = 'Biped',
      tech = 'Inner Sphere',
    }: {
      weapons?: readonly string[];
      mass?: number;
      config?: string;
      tech?: string;
    } = {},
  ) {
    const warnings: string[] = [];
    const lines = [
      'chassis:Slots',
      `Config:${config}`,
      `techbase:${tech}`,
      `mass:${mass}`,
      `Weapons:${weapons.length}`,
      ...weapons,
      ...sections,
    ];
    const { equipment } = mtfUnit(lines, (text) => warnings.push(text));
    return { equipment, warnings };
  }

  const range = (start: number, size: number) =>
    Array.from({ length: size }, (_, index) => start + index);

  it('adds each complete mount that the list does not have', () => {
    const maces = ['Left Arm:', ...repeat(8, 'Mace')];
    const mace = { id: 'mace', location: 'LEFT_ARM' };
    expect(equip(maces).equipment).toStrictEqual([
      { ...mace, slots: range(0, 8) },
    ]);
    // At 40 tons a mace takes four slots.
    expect(
      equip(maces, { weapons: ['Mace, Left Arm'], mass: 40 }).equipment,
    ).toStrictEqual([mace, { ...mace, slots: range(4, 4) }]);
    // A superheavy unit needs half the slots (Mek.java:3484-3492).
    expect(
      equip(['Left Arm:', ...repeat(6, 'Mace')], { mass: 110 }).equipment,
    ).toStrictEqual([{ ...mace, slots: range(0, 6) }]);
  });

  it('keeps the marks of a mount', () => {
    const shield = 'ISSmallShield (R) (OMNIPOD) (ARMORED)';
    const mount = {
      id: 'smallshield',
      location: 'LEFT_ARM',
      isRearMounted: true,
      isOmniPodMounted: true,
    };
    expect(equip(['Left Arm:', ...repeat(6, shield)]).equipment).toStrictEqual([
      { ...mount, slots: range(0, 3) },
      { ...mount, slots: range(3, 3) },
    ]);
  });

  it('takes no ammunition for a weapon', () => {
    expect(
      equip([
        'Left Arm:',
        'ISMediumLaser',
        'Right Torso:',
        'IS Ammo AC/20',
        'Medium Laser Ammunition',
      ]).equipment,
    ).toStrictEqual([{ id: 'medium-laser', location: 'LEFT_ARM', slots: [0] }]);
  });

  it('makes one mount of the talons of all legs', () => {
    const legs = ['Front Left', 'Front Right', 'Rear Right', 'Rear Left'];
    const sections = legs.flatMap((leg) => [`${leg} Leg:`, 'Talons', 'Talons']);
    expect(
      equip(sections, { mass: 60, config: 'Quad' }).equipment,
    ).toStrictEqual([
      { id: 'talons', location: 'REAR_LEFT_LEG', slots: [0, 1] },
    ]);
  });

  it('joins the halves of a split weapon, whichever the list names', () => {
    const cannon = [
      'Left Arm:',
      ...repeat(6, 'ISAC20'),
      'Left Torso:',
      ...repeat(4, 'ISAC20'),
    ];
    expect(equip(cannon).equipment).toStrictEqual([
      { id: 'ac-20', location: 'LEFT_ARM', slots: range(0, 6) },
    ]);
    expect(
      equip(cannon, { weapons: ['AC/20, Left Torso'] }).equipment,
    ).toStrictEqual([{ id: 'ac-20', location: 'LEFT_TORSO' }]);

    // The list and the slots use different names for this one.
    const missile = [
      'Left Arm:',
      ...repeat(10, 'CLArrowIV'),
      'Left Torso:',
      ...repeat(5, 'CLArrowIV'),
    ];
    expect(
      equip(missile, { weapons: ['Arrow IV, Left Torso'] }).equipment,
    ).toStrictEqual([{ id: 'arrow-iv', location: 'LEFT_TORSO' }]);
  });

  it('keeps one list line when the slots hold only one split weapon', () => {
    // A Thumper takes 15 slots; here they are spread over three locations.
    const thumper = [
      ...['Center Torso:', 'ISThumper'],
      ...['Left Torso:', ...repeat(7, 'ISThumper')],
      ...['Right Torso:', ...repeat(7, 'ISThumper')],
    ];
    const weapons = ['Thumper, Center Torso', 'Thumper, Right Torso'];
    expect(equip(thumper, { weapons }).equipment).toStrictEqual([
      { id: 'thumper', location: 'CENTER_TORSO' },
    ]);

    // Slots for two keep both lines.
    const two = [
      ...['Left Arm:', ...repeat(6, 'ISAC20')],
      ...['Left Torso:', ...repeat(4, 'ISAC20')],
      ...['Right Arm:', ...repeat(6, 'ISAC20')],
      ...['Right Torso:', ...repeat(4, 'ISAC20')],
    ];
    expect(
      equip(two, { weapons: ['AC/20, Left Arm', 'AC/20, Right Arm'] })
        .equipment,
    ).toStrictEqual([
      { id: 'ac-20', location: 'LEFT_ARM' },
      { id: 'ac-20', location: 'RIGHT_ARM' },
    ]);
  });

  it('splits a weapon of eight slots, but none of seven', () => {
    const split = (name: string, arm: number) => [
      ...['Left Arm:', ...repeat(arm, name)],
      ...['Left Torso:', ...repeat(3, name)],
    ];
    expect(
      equip(split('CLHAG30', 5), { tech: 'Clan' }).equipment,
    ).toStrictEqual([
      { id: 'hag30', location: 'LEFT_ARM', slots: range(0, 5) },
    ]);
    expect(equip(split('ISGaussRifle', 4)).equipment).toStrictEqual([]);
  });

  it('continues a split weapon in the inner location first', () => {
    const sections = [
      ...['Left Torso:', ...repeat(6, 'ISAC20')],
      ...['Center Torso:', ...repeat(4, 'ISAC20')],
      ...['Left Leg:', ...repeat(4, 'ISAC20')],
    ];
    // The leg comes first in native order and finds its rest in the torso.
    expect(equip(sections)).toStrictEqual({
      equipment: [{ id: 'ac-20', location: 'LEFT_LEG', slots: range(0, 4) }],
      warnings: [
        'Incomplete source weapon allocation: ac-20 at CENTER_TORSO',
        'Incomplete source weapon allocation: ac-20 at CENTER_TORSO',
        'Incomplete source weapon allocation: ac-20 at CENTER_TORSO',
        'Incomplete source weapon allocation: ac-20 at CENTER_TORSO',
      ],
    });
  });

  it('reports an incomplete mount and does not make one up', () => {
    expect(equip(['Left Arm:', 'Mace', 'Unknown widget'])).toStrictEqual({
      equipment: [],
      warnings: ['Incomplete source weapon allocation: mace at LEFT_ARM'],
    });
  });

  it.each([
    ['Rock Cutter', 'rock-cutter', 5],
    ['Backhoe', 'backhoe', 6],
  ])('finds the %s behind slots with a size', (name, id, count) => {
    const size = repeat(3, 'Communications Equipment:SIZE:3.0');
    const sections = ['Left Torso:', ...size, ...repeat(count, name)];
    expect(equip(sections, { mass: 100 }).equipment).toStrictEqual([
      { id, location: 'LEFT_TORSO', slots: range(3, count) },
    ]);
  });

  it('takes the variant of a weapon from the side of the unit', () => {
    const slots = ['Left Torso:', ...repeat(4, 'LB 2-X AC')];
    const ids = ['Inner Sphere', 'Clan'].map((tech) => {
      const { equipment } = equip(slots, { tech });
      return equipment;
    });
    expect(ids).toMatchObject([
      [{ id: 'lb-2-x-ac' }],
      [{ id: 'clan-lb-2-x-ac' }],
    ]);
  });

  it('takes the variant of a listed weapon from its slots', () => {
    expect(
      equip(
        [
          ...['Right Arm:', ...repeat(3, 'ISHeavyRifle')],
          ...['Left Arm:', 'ISSRM4 (OS)'],
        ],
        {
          weapons: ['Rifle (Cannon, Heavy), Right Arm', 'SRM 4 (OS), Left Arm'],
        },
      ).equipment,
    ).toStrictEqual([
      { id: 'heavy-rifle', location: 'RIGHT_ARM' },
      { id: 'issrm4-os', location: 'LEFT_ARM' },
    ]);
  });

  it('reads the marks and counts of a list line', () => {
    const weapons = [
      'Medium Laser (R), CT, Ammo:3',
      'AC/20, Ammo:5, Right Arm',
      ', Head',
      'no location',
      'LRM 5,',
    ];
    expect(equip([], { weapons }).equipment).toStrictEqual([
      { id: 'medium-laser', location: 'CENTER_TORSO', isRearMounted: true },
      { id: 'ac-20', location: 'RIGHT_ARM' },
      { id: 'lrm-5', location: 'UNKNOWN' },
    ]);
  });

  it('adds one chaff pod for each location that lists none', () => {
    const sections = ['Left Torso', 'Right Torso', 'Head'].flatMap((name) => [
      `${name}:`,
      'ISChaffPod (OMNIPOD)|ISChaffPod',
      'Chaff Pod',
    ]);
    expect(
      equip(sections, { weapons: ['Chaff Pod, Left Torso'] }).equipment,
    ).toStrictEqual([
      { id: 'chaff-pod', location: 'LEFT_TORSO' },
      { id: 'chaffpod', location: 'RIGHT_TORSO' },
      { id: 'chaffpod', location: 'HEAD' },
    ]);
  });

  it('keeps equipment without a location', () => {
    // MtfFile.java:1224-1235, Revenant UBM-1A.mtf:40.
    const mount = {
      id: 'smartroboticcontrolsystem',
      location: 'Unallocated',
    };
    expect(
      mtfUnit([
        'chassis:Test',
        'nocrit:SmartRoboticControlSystem:None',
        'nocrit:CLCASE:RT',
        'nocrit:SmartRoboticControlSystem',
        'nocrit:SmartRoboticControlSystem:RT',
      ]).equipment,
    ).toStrictEqual([mount, mount]);
  });
});
