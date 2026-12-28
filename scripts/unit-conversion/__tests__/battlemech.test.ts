/**
 * BattleMech source facts.
 */
import { SourceError } from '../python-values';
import { validate } from '../schema';
import { mtfUnit } from './helpers';

/** A 50-ton test design with more lines. */
function convert(...lines: readonly string[]) {
  return mtfUnit(['chassis:Test', 'model:One', 'mass:50', ...lines]);
}

function repeat(count: number, ...lines: readonly string[]): string[] {
  return Array.from({ length: count }, () => lines).flat();
}

describe('BattleMech header', () => {
  it('records full head ejection only for its exact name', () => {
    expect(convert('ejection:Full Head Ejection System').fullHeadEjection).toBe(
      true,
    );
    expect(convert('ejection:Ejection Seat').fullHeadEjection).toBeUndefined();
    expect(convert().fullHeadEjection).toBeUndefined();
  });

  it('writes the fields in a fixed order and leaves out what is absent', () => {
    expect(Object.keys(convert())).toStrictEqual(
      (
        'id chassis model unitType configuration techBase rulesLevel era year tonnage ' +
        'engine gyro cockpit structure armor heatSinks movement equipment criticalSlots'
      ).split(' '),
    );
    expect(convert()).toMatchObject({
      id: 'test-one',
      unitType: 'BattleMech',
      configuration: 'Biped',
      rulesLevel: 'INTRODUCTORY',
      era: 'SUCCESSION_WARS',
      year: 3025,
      engine: { type: 'FUSION', rating: 0 },
      armor: { type: 'STANDARD', allocation: {} },
      heatSinks: { type: 'SINGLE', count: 10 },
    });
  });

  it('puts the later fields behind the source in their order', () => {
    const unit = convert(
      'Config:Biped OmniMek',
      'techbase:Mixed (Clan Chassis)',
      'rules level:2',
      'base chassis heat sinks:10',
      'clanname:Nova',
    );
    expect(Object.keys(unit).slice(-4)).toStrictEqual([
      'componentTechBases',
      'isOmni',
      'baseChassisHeatSinks',
      'clanName',
    ]);
  });

  it.each([
    'Biped OmniMek',
    'Quad OmniMek',
    'QuadVee OmniMek',
    'Tripod OmniMek',
  ])('reads %s as an Omni', (config) => {
    // MtfFile.java:358-359: the suffix decides, not the geometry.
    const unit = convert(
      `Config:${config}`,
      'heat sinks:12 Double',
      'base chassis heat sinks:8',
      'clanname:Nova',
    );
    expect(unit).toMatchObject({
      isOmni: true,
      // Java raises a value below ten (:601-606); the catalog keeps the source.
      baseChassisHeatSinks: 8,
      heatSinks: { type: 'DOUBLE', count: 12 },
      clanName: 'Nova',
    });
  });

  it.each([
    'Biped',
    'Quad',
    'LAM',
    'Tripod',
    'Biped FrankenMek',
    'Biped omnimek',
  ])('adds no Omni field for %s', (config) => {
    const keys = Object.keys(convert(`Config:${config}`, 'clanname:   '));
    for (const key of ['isOmni', 'baseChassisHeatSinks', 'clanName', 'lamType'])
      expect(keys).not.toContain(key);
    expect(convert(`Config:${config}`, 'clanname:Howler').clanName).toBe(
      'Howler',
    );
  });

  it('rejects base heat sinks that are no number, as Java does', () => {
    expect(() => convert('base chassis heat sinks:ten')).toThrow(
      new SourceError("Invalid base chassis heat sinks value: 'ten'"),
    );
  });

  it.each(['Standard', 'Bimodal'])('keeps the LAM type %s', (type) => {
    expect(convert('Config:LAM', `lam:${type}`).lamType).toBe(type);
  });

  it('reads the level of every tech base the same way', () => {
    // MtfFile.java:828-902.
    const levels = [
      'INTRODUCTORY',
      'STANDARD',
      'ADVANCED',
      'EXPERIMENTAL',
      'UNOFFICIAL',
    ];
    for (const tech of [
      'Inner Sphere',
      'Clan',
      'Mixed (IS Chassis)',
      'Mixed (Clan Chassis)',
    ])
      expect(
        levels.map(
          (_, index) =>
            convert(`techbase:${tech}`, `rules level:${index + 1}`).rulesLevel,
        ),
      ).toStrictEqual(levels);
  });

  it.each([
    ['Mixed (IS Chassis)', '300 XXL (Clan) Engine', 'CLAN', 'XXL'],
    ['Mixed (IS Chassis)', '285 XL Engine(IS)', 'INNER_SPHERE', 'XL'],
    ['Mixed (IS Chassis)', '200 Fusion Engine', 'INNER_SPHERE', 'FUSION'],
    ['Mixed (IS Chassis)', '300 XL (Clan) Engine', 'CLAN', 'CLAN_XL'],
    // The name alone does not show the side of these.
    ['Mixed (IS Chassis)', '250 XL (C) Engine', 'CLAN', 'CLAN_XL'],
    ['Mixed (Clan Chassis)', '300 XL Engine', 'CLAN', 'CLAN_XL'],
    ['Mixed (Clan Chassis)', '300 XL (Clan) Engine', 'CLAN', 'CLAN_XL'],
    ['Mixed (Clan Chassis)', '350 XXL (Clan) Engine', 'CLAN', 'XXL'],
    ['Mixed (Clan Chassis)', '300 Fusion Engine', 'CLAN', 'FUSION'],
    ['Mixed (Clan Chassis)', '375 XL Engine(IS)', 'INNER_SPHERE', 'XL'],
    [
      'Mixed (Clan Chassis)',
      '300 Light Fusion Engine(Inner Sphere)',
      'INNER_SPHERE',
      'LIGHT',
    ],
  ])('takes the engine side of %s with %s: %s', (tech, line, side, type) => {
    // MtfFile.java:387-392, Entity.java:13668-13674.
    const unit = convert(`techbase:${tech}`, `engine:${line}`);
    expect(unit.techBase).toBe('MIXED');
    expect(Object.entries(unit.componentTechBases ?? {})).toStrictEqual([
      ['chassis', tech.includes('Clan') ? 'CLAN' : 'INNER_SPHERE'],
      ['engine', side],
    ]);
    expect(unit.engine).toStrictEqual({ type, rating: parseInt(line, 10) });
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it.each(['Clan', 'Inner Sphere', 'Mixed'])(
    'infers no part sides for %s',
    (tech) => {
      const unit = convert(`techbase:${tech}`, 'engine:300 XL Engine');
      expect(unit).not.toHaveProperty('componentTechBases');
    },
  );

  it('keeps mount quirks with their mounts', () => {
    // Enforcer ENF-5A Enforcer II.mtf:32-34.
    const mount = 'RA:3:Autocannon/10';
    const unit = convert(
      'quirk:easy_maintain',
      `weaponquirk:imp_cooling:${mount}`,
      `weaponquirk:ammo_feed_problems:${mount}`,
      `weaponquirk:fast_reload:${mount}`,
    );
    expect(unit.quirks).toStrictEqual(['easy_maintain']);
    expect(unit.weaponQuirks).toStrictEqual({
      [mount]: ['imp_cooling', 'ammo_feed_problems', 'fast_reload'],
    });
    expect(() => convert('weaponquirk:accurate:RA:x:Laser')).toThrow(
      SourceError,
    );
  });

  it('ends a text at an empty line and needs one text for the makers', () => {
    const makers = ['manufacturer:M', 'systemmanufacturer:CHASSIS:Type: 10X'];
    expect(convert(...makers)).not.toHaveProperty('fluff');
    expect(
      convert('Overview: one', 'mass:20', '', 'history:', ...['', ...makers]),
    ).toMatchObject({
      tonnage: 50,
      fluff: {
        overview: 'one\nmass:20',
        history: '',
        manufacturer: 'M',
        systemManufacturer: { CHASSIS: 'Type: 10X' },
      },
    });
    expect(convert('notes:kept nowhere').fluff).toStrictEqual({});
  });
});

describe('BattleMech heat sink kit', () => {
  // MtfFile.java:152,277-282,737,1645-1648, Mek.java:233,5326-5330.
  const KIT = 'heat sink kit:RISC Heat Sink Override Kit';

  it.each([
    KIT,
    KIT.replace('heat sink kit', 'Heat Sink Kit'),
    KIT.replace('heat sink kit', 'HEAT SINK KIT'),
    `  ${KIT}  `,
    `\t${KIT}\t`,
  ])('reads %j and changes no other field', (line) => {
    for (const config of [
      'Biped OmniMek',
      'Quad',
      'QuadVee',
      'LAM',
      'Tripod',
    ]) {
      const plain = convert(`Config:${config}`, 'heat sinks:15 IS Double');
      expect(plain).not.toHaveProperty('riscHeatSinkOverrideKit');
      expect(
        convert(`Config:${config}`, line, 'heat sinks:15 IS Double'),
      ).toStrictEqual({ ...plain, riscHeatSinkOverrideKit: true });
    }
  });

  it.each([
    'heat sink kit:',
    'heat sink kit: RISC Heat Sink Override Kit',
    'heat sink kit:\tRISC Heat Sink Override Kit',
    'heat sink kit:risc heat sink override kit',
    'heat sink kit:RISC HEAT SINK OVERRIDE KIT',
    'heat sink kit:None',
    'heat sink kit:Override Kit',
    'heat sink kit:RISC Heat Sink Override Kit (Clan)',
    'heat sink kit:RISC Heat Sink Override Kit Extra',
    'heat sink kit :RISC Heat Sink Override Kit',
    'heat  sink kit:RISC Heat Sink Override Kit',
    'heat_sink_kit:RISC Heat Sink Override Kit',
    'heatsinkkit:RISC Heat Sink Override Kit',
    'heat sink override kit:RISC Heat Sink Override Kit',
    'heat sinks kit:RISC Heat Sink Override Kit',
    'kit:RISC Heat Sink Override Kit',
    'risc heat sink override kit:true',
    `# ${KIT}`,
    `deployment:${KIT}`,
  ])('does not read %j', (line) => {
    expect(convert(line)).not.toHaveProperty('riscHeatSinkOverrideKit');
  });

  it('lets the last line decide', () => {
    expect(convert('heat sink kit:None', KIT).riscHeatSinkOverrideKit).toBe(
      true,
    );
    for (const last of ['heat sink kit:None', 'heat sink kit:'])
      expect(convert(KIT, last)).not.toHaveProperty('riscHeatSinkOverrideKit');
  });
});

describe('BattleMech armor and structure', () => {
  it('joins the front and rear points of a torso', () => {
    const armor = convert(
      'armor:Heat-Dissipating(Clan)',
      'HD armor:9',
      'CT armor:30',
      'RTC armor:5',
    ).armor;
    expect(armor).toStrictEqual({
      type: 'HEAT_DISSIPATING',
      allocation: { HEAD: 9, CENTER_TORSO: { front: 30, rear: 5 } },
    });
  });

  it('keeps the codes of quad legs, and drops rear points without a front', () => {
    const { allocation } = convert('FLL armor:12', 'RTL armor:4')
      .armor as Readonly<Record<string, unknown>>;
    expect(allocation).toStrictEqual({ FLL: 12 });
  });

  it('keeps the type of every location of Patchwork armor', () => {
    // MtfFile.java:478-483; the codes of EquipmentType.java:85-112.
    const unit = convert(
      'armor:Patchwork',
      'HD armor:Clan Standard(Clan):9',
      'CT armor:IS Reactive(Inner Sphere):30',
      'RTC armor:5',
      'LT armor:IS Reflective(Inner Sphere):20',
      'RTL armor:4',
      'RT armor:IS Heavy Industrial(Inner Sphere):21',
      'RTR armor:3',
      'LA armor:IS Hardened(Inner Sphere):15',
      'RA armor:IS Standard(Inner Sphere):16',
      'LL armor:IS Ferro-Fibrous(Inner Sphere):17',
      'RL armor:Clan Ferro-Fibrous:18',
    );
    expect(unit.armor).toStrictEqual({
      type: 'PATCHWORK',
      allocation: {
        HEAD: 9,
        CENTER_TORSO: { front: 30, rear: 5 },
        LEFT_TORSO: { front: 20, rear: 4 },
        RIGHT_TORSO: { front: 21, rear: 3 },
        LEFT_ARM: 15,
        RIGHT_ARM: 16,
        LEFT_LEG: 17,
        RIGHT_LEG: 18,
      },
      typeByLocation: {
        HEAD: 0,
        CENTER_TORSO: 2,
        LEFT_TORSO: 3,
        RIGHT_TORSO: 15,
        LEFT_ARM: 4,
        RIGHT_ARM: 0,
        LEFT_LEG: 1,
        RIGHT_LEG: 1,
      },
    });
    expect(validate('unit', unit)).toStrictEqual([]);
  });

  it('ignores points that are no number but not an unknown type', () => {
    expect(
      convert('armor:Patchwork', 'HD armor:Clan Standard(Clan):bad').armor,
    ).toStrictEqual({ type: 'PATCHWORK', allocation: {} });
    for (const lines of [
      ['armor:Unobtanium(Inner Sphere)'],
      ['armor:Patchwork', 'HD armor:Unobtanium(Inner Sphere):9'],
    ])
      expect(() => convert(...lines)).toThrow(
        new SourceError("UNSUPPORTED_ARMOR: 'Unobtanium(Inner Sphere)'"),
      );
  });

  // MtfFile.java:362-411,669-702; lines of Schwerer Gustav.mtf.
  const GUSTAV = [
    'Config:Biped FrankenMek',
    'structure:Hybrid',
    'LA structure:IS Endo Steel:65',
    'RT structure:IS Endo Steel:70',
    'HD structure:Standard:100',
  ];

  it('keeps the donor of every FrankenMek location', () => {
    expect(convert(...GUSTAV).structure).toStrictEqual({
      type: 'STANDARD',
      locationTonnage: { LEFT_ARM: 65, RIGHT_TORSO: 70, HEAD: 100 },
      typeByLocation: {
        LEFT_ARM: 'ENDO_STEEL',
        RIGHT_TORSO: 'ENDO_STEEL',
        HEAD: 'STANDARD',
      },
    });
    expect(convert(...GUSTAV.slice(1)).structure).toStrictEqual({
      type: 'STANDARD',
    });
  });

  it.each(['Unknown Alloy', 'ENDO_STEEL'])(
    'rejects the donor type %s',
    (type) => {
      const lines = GUSTAV.map((line) => line.replace('IS Endo Steel', type));
      expect(() => convert(...lines)).toThrow(
        new SourceError(`Unknown structure type for la: ${type}`),
      );
    },
  );

  it('reads a tonnage alone, and gives it a type unless Hybrid', () => {
    const franken = (structure: string, line: string) =>
      convert('Config:Biped FrankenMek', `structure:${structure}`, line)
        .structure;
    expect(franken('Standard', 'LA structure:35')).toStrictEqual({
      type: 'STANDARD',
      locationTonnage: { LEFT_ARM: 35 },
      typeByLocation: { LEFT_ARM: 'STANDARD' },
    });
    expect(franken('Hybrid', 'LA structure:35')).toStrictEqual({
      type: 'STANDARD',
      locationTonnage: { LEFT_ARM: 35 },
      typeByLocation: {},
    });
    expect(() => franken('Hybrid', 'LA structure::35')).toThrow(
      new SourceError('Unknown structure type for la: '),
    );
    expect(() => franken('Hybrid', 'LA structure:Standard:x')).toThrow(
      new SourceError('Invalid FrankenMek structure tonnage for la: x'),
    );
  });

  it('gives a donor without a side the side of the chassis', () => {
    const { structure } = convert(
      'Config:Biped FrankenMek',
      'techbase:Mixed (Clan Chassis)',
      'structure:Hybrid',
      'LA structure:Endo-Composite:50',
      'RA structure:IS Endo Steel:50',
      'LL structure:Clan Endo Steel:50',
    );
    expect(structure).toMatchObject({
      typeByLocation: {
        LEFT_ARM: 'ENDO_COMPOSITE_CLAN',
        RIGHT_ARM: 'ENDO_STEEL',
        LEFT_LEG: 'ENDO_STEEL_CLAN',
      },
    });
  });
});

describe('BattleMech critical slots', () => {
  const EMPTY = '-Empty-';

  it('cuts or fills every location to its size', () => {
    // TripodMek.java:63-68: the center leg has six slots.
    const leg = ['Hip', 'Upper Leg Actuator', 'Foot Actuator', EMPTY];
    const { criticalSlots } = convert(
      'Center Leg:',
      'Hip',
      'Rear Left Leg:',
      ...leg,
      'ISHeavyGauss Ammo',
      'ISHeavyGauss Ammo',
      ...repeat(6, EMPTY),
      'Left Arm:',
      'Shoulder',
      'Head:',
    );
    expect(criticalSlots).toStrictEqual({
      CENTER_LEG: ['Hip', null, null, null, null, null],
      REAR_LEFT_LEG: [
        ...leg.slice(0, 3),
        null,
        'ISHeavyGauss Ammo',
        'ISHeavyGauss Ammo',
      ],
      LEFT_ARM: ['Shoulder', ...Array(11).fill(null)],
    });
  });

  it('keeps center leg armor, slots and weapons together', () => {
    const unit = convert(
      'Config:Tripod',
      'CL armor:40',
      'Weapons:1',
      'A-Pod, Center Leg',
      'Center Leg:',
      'Hip',
      'ISA-Pod',
    );
    expect(unit).toMatchObject({
      configuration: 'Tripod',
      armor: { allocation: { CENTER_LEG: 40 } },
      equipment: [{ id: 'a-pod', location: 'CENTER_LEG' }],
      criticalSlots: { CENTER_LEG: ['Hip', 'ISA-Pod', null, null, null, null] },
    });
  });

  it('keeps a slot with a size, but no other line with a colon', () => {
    const tool = 'Communications Equipment:SIZE:3.0';
    const { criticalSlots } = convert('Right Torso:', tool, 'x:y', tool);
    expect(criticalSlots).toMatchObject({
      RIGHT_TORSO: [tool, tool, ...Array(10).fill(null)],
    });
  });
});

describe('BattleMech movement', () => {
  it('gives no jump MP to the two designs that state it without a jet', () => {
    const movement = (chassis: string, model: string) =>
      mtfUnit([
        `chassis:${chassis}`,
        `model:${model}`,
        'mass:50',
        'walk mp:4',
        'jump mp:4',
      ]).movement;
    const aquatic = 'Spindrift Aquatic SecurityMech';
    expect(movement('Hatamoto-Kaeru', 'HTM-35X')).toStrictEqual({
      walk: 4,
      jump: 0,
    });
    expect(movement(aquatic, 'SDT-1A')).toStrictEqual({ walk: 4, jump: 0 });
    expect(movement(aquatic, 'SDT-1')).toStrictEqual({ walk: 4, jump: 4 });
  });
});
