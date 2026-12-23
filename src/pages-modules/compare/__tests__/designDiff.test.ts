/**
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import {
  diffDesigns,
  toComparableDesign,
} from '@/pages-modules/compare/designDiff';

// Names come from the shared equipment owner, not from the compare code.
jest.mock('@/services/equipment/EquipmentLookupService', () => {
  const names: Record<string, string> = {
    'ac-20': 'AC/20',
    'medium-laser': 'Medium Laser',
  };
  return {
    getEquipmentLookupService: () => ({
      getById: (id: string) => (names[id] ? { name: names[id] } : undefined),
    }),
  };
});

const stockAtlas = {
  id: 'Atlas AS7-D',
  chassis: 'Atlas',
  model: 'AS7-D',
  tonnage: 100,
  unitType: 'BattleMech',
  techBase: 'INNER_SPHERE',
  engine: { type: 'STANDARD', rating: 300 },
  structure: { type: 'STANDARD' },
  movement: { walk: 3, jump: 0 },
  heatSinks: { type: 'SINGLE', count: 20 },
  armor: {
    type: 'STANDARD',
    allocation: {
      HEAD: 9,
      CENTER_TORSO: { front: 47, rear: 14 },
      LEFT_ARM: 34,
    },
  },
  equipment: [
    { id: 'medium-laser', location: 'LEFT_ARM' },
    { id: 'medium-laser', location: 'LEFT_ARM' },
    { id: 'ac-20', location: 'RIGHT_TORSO' },
  ],
};

const savedAtlas = {
  ...stockAtlas,
  id: 'custom-1',
  model: 'AS7-X',
  heatSinks: { type: 'DOUBLE', count: 20 },
  movement: { walk: 3, jump: 2 },
  armor: {
    type: 'FERRO_FIBROUS',
    allocation: {
      HEAD: 9,
      CENTER_TORSO: { front: 50, rear: 11 },
      LEFT_ARM: 30,
      LEFT_LEG: 41,
    },
  },
  equipment: [
    { id: 'medium-laser', location: 'LEFT_ARM' },
    { id: 'ac-20', location: 'RIGHT_TORSO' },
    { id: 'ac-20', location: 'RIGHT_TORSO' },
    { id: 'jump-jet', location: 'LEFT_LEG' },
  ],
};

function diff() {
  return diffDesigns(
    toComparableDesign(savedAtlas, 'Atlas AS7-X (saved)'),
    toComparableDesign(stockAtlas, 'Atlas AS7-D'),
  );
}

describe('diffDesigns stats', () => {
  it('flags only the stats that actually changed', () => {
    const changed = diff()
      .stats.filter((row) => row.changed)
      .map((row) => row.label);
    expect(changed).toEqual([
      'Jump MP',
      'Heat Sinks',
      'Armor Type',
      'Total Armor',
    ]);
  });

  it('shows both values with units', () => {
    const rows = Object.fromEntries(diff().stats.map((r) => [r.label, r]));
    expect(rows['Total Armor']).toMatchObject({ delta: 37 });
    expect(rows['Jump MP']).toMatchObject({ delta: 2 });
    expect(rows['Heat Sinks']).not.toHaveProperty('delta');
    expect(rows['Heat Sinks']).toMatchObject({
      design: '20 DOUBLE',
      base: '20 SINGLE',
    });
    expect(rows['Total Armor']).toMatchObject({
      design: '141 pts',
      base: '104 pts',
    });
    expect(rows['Tonnage']).toMatchObject({
      design: '100t',
      base: '100t',
      changed: false,
    });
  });

  it('marks values missing from either side instead of inventing them', () => {
    const { heatSinks: _drop, ...noHeatSinks } = stockAtlas;
    const result = diffDesigns(
      toComparableDesign(savedAtlas, 'saved'),
      toComparableDesign(noHeatSinks, 'stock'),
    );
    const row = result.stats.find((r) => r.label === 'Heat Sinks');
    expect(row).toMatchObject({ base: null, changed: true });
  });
});

describe('small-unit stats as recorded', () => {
  it('reports the infantry secondary weapon count per squad, with no placeholder tons', () => {
    const unit = {
      unitType: 'Infantry',
      tonnage: 0,
      primaryWeapon: 'Rifle',
      secondaryWeapon: { id: 'mg', name: 'Machine Gun', count: 2 },
    };
    const result = diffDesigns(
      toComparableDesign(unit, 'saved'),
      toComparableDesign(
        { ...unit, secondaryWeapon: { ...unit.secondaryWeapon, count: 1 } },
        'base',
      ),
    );
    const rows = Object.fromEntries(result.stats.map((r) => [r.label, r]));
    expect(rows['Tonnage']).toBeUndefined();
    expect(rows['Primary Weapon']).toMatchObject({ design: 'Rifle' });
    expect(rows['Secondary Weapon']).toMatchObject({ design: 'Machine Gun' });
    expect(rows['Secondary per Squad']).toMatchObject({
      design: '2',
      base: '1',
      delta: 1,
      changed: true,
    });
    expect(rows['Total Troopers']).toBeUndefined();
  });

  it('keeps zero armor distinct from unknown armor and never infers troopers from tons', () => {
    const result = diffDesigns(
      toComparableDesign(
        { unitType: 'BattleArmor', armor: { perTrooper: 0 }, tonnage: 5 },
        'saved',
      ),
      toComparableDesign(
        { family: 'battlearmor', squadSize: 4, armorPerTrooper: '6' },
        'base',
      ),
    );
    const rows = Object.fromEntries(result.stats.map((r) => [r.label, r]));
    expect(rows['Armor per Trooper']).toEqual({
      label: 'Armor per Trooper',
      design: '0 pts',
      base: null,
      changed: true,
    });
    expect(rows['Squad Size']).toMatchObject({ design: null, base: '4' });
    expect(rows['Squad Size']).not.toHaveProperty('delta');
    expect(rows['Tonnage']).toBeUndefined();
  });

  it('keeps Battle Armor points and squad counts separate from other families', () => {
    const result = diffDesigns(
      toComparableDesign(
        {
          unitType: 'BattleArmor',
          armorPerTrooper: 6,
          squadSize: 4,
          tonnage: 4,
        },
        'saved',
      ),
      toComparableDesign(
        { ...stockAtlas, squadSize: 4, armorPerTrooper: 6 },
        'base',
      ),
    );
    const rows = Object.fromEntries(result.stats.map((r) => [r.label, r]));
    expect(rows['Tonnage']).toMatchObject({ design: null, base: '100t' });
    expect(rows['Tonnage']).not.toHaveProperty('delta');
    expect(rows['Armor per Trooper']).toMatchObject({
      design: '6 pts',
      base: null,
    });
    expect(rows['Squad Size']).toMatchObject({ design: '4', base: null });
    expect(rows['Total Armor']).toMatchObject({
      design: null,
      base: '104 pts',
    });
  });
});

describe('diffDesigns armor', () => {
  it('spells stock and saved Mech locations the same way', () => {
    const saved = {
      ...stockAtlas,
      armor: {
        type: 'STANDARD',
        allocation: {
          Head: 9,
          'Center Torso': { front: 47, rear: 14 },
          'Left Arm': 34,
          'Center Leg': 0,
        },
      },
    };
    const result = diffDesigns(
      toComparableDesign(saved, 'saved'),
      toComparableDesign(stockAtlas, 'stock'),
    );
    expect(result.armor.map((r) => [r.location, r.changed])).toEqual([
      ['HEAD', false],
      ['CENTER_TORSO', false],
      ['LEFT_ARM', false],
    ]);
  });

  it('compares each location front and rear separately', () => {
    const rows = Object.fromEntries(
      diff().armor.map((row) => [row.location, row]),
    );
    expect(rows.CENTER_TORSO).toEqual({
      location: 'CENTER_TORSO',
      design: { front: 50, rear: 11 },
      base: { front: 47, rear: 14 },
      delta: 0,
      changed: true,
    });
    expect(rows.LEFT_ARM).toMatchObject({ delta: -4, changed: true });
    expect(rows.HEAD).toMatchObject({ delta: 0, changed: false });
  });

  it('keeps a location present on only one side', () => {
    const row = diff().armor.find((r) => r.location === 'LEFT_LEG');
    expect(row).toEqual({
      location: 'LEFT_LEG',
      design: { front: 41 },
      base: null,
      delta: 41,
      changed: true,
    });
  });

  it('lists locations in design order then base-only extras', () => {
    const result = diffDesigns(
      toComparableDesign(stockAtlas, 'a'),
      toComparableDesign(savedAtlas, 'b'),
    );
    expect(result.armor.map((r) => r.location)).toEqual([
      'HEAD',
      'CENTER_TORSO',
      'LEFT_ARM',
      'LEFT_LEG',
    ]);
  });

  it('flags a rear-only change at an equal front', () => {
    const rearOnly = {
      ...stockAtlas,
      armor: {
        type: 'STANDARD',
        allocation: { CENTER_TORSO: { front: 47, rear: 10 } },
      },
    };
    const [row] = diffDesigns(
      toComparableDesign(rearOnly, 'a'),
      toComparableDesign(
        {
          ...stockAtlas,
          armor: {
            type: 'STANDARD',
            allocation: { CENTER_TORSO: { front: 47, rear: 14 } },
          },
        },
        'b',
      ),
    ).armor;
    expect(row).toMatchObject({ delta: -4, changed: true });
  });

  it('reports no armor rows when neither side records an allocation', () => {
    const { armor: _a, ...bare } = stockAtlas;
    expect(
      diffDesigns(toComparableDesign(bare, 'a'), toComparableDesign(bare, 'b'))
        .armor,
    ).toEqual([]);
  });
});

describe('diffDesigns equipment', () => {
  it('keys mounts by catalog id and facing, not by display name', () => {
    const named = (name: string, rear?: boolean) => ({
      ...stockAtlas,
      equipment: [
        { id: 'is-ammo-lrm-10', name, location: 'BODY' },
        { id: 'medium-laser', location: 'CENTER_TORSO', isRearMounted: rear },
      ],
    });
    const result = diffDesigns(
      toComparableDesign(named('LRM 10 Ammo', false), 'saved'),
      toComparableDesign(named('IS Ammo LRM-10', true), 'stock'),
    );
    expect(result.equipment.added).toEqual([
      { name: 'Medium Laser', location: 'CENTER_TORSO', count: 1 },
    ]);
    expect(result.equipment.removed).toEqual([
      { name: 'Medium Laser', location: 'CENTER_TORSO', count: 1, rear: true },
    ]);
    expect(result.equipment.unchangedCount).toBe(1);
  });

  it('counts added and removed mounts per item and location', () => {
    const { equipment } = diff();
    expect(equipment.added).toEqual([
      { name: 'AC/20', location: 'RIGHT_TORSO', count: 1 },
      { name: 'Jump Jet', location: 'LEFT_LEG', count: 1 },
    ]);
    expect(equipment.removed).toEqual([
      { name: 'Medium Laser', location: 'LEFT_ARM', count: 1 },
    ]);
    expect(equipment.unchangedCount).toBe(2);
  });

  it('reports an unrecorded equipment list as unknown, not empty', () => {
    const { equipment: _e, ...bare } = stockAtlas;
    const result = diffDesigns(
      toComparableDesign(savedAtlas, 'a'),
      toComparableDesign(bare, 'b'),
    );
    expect(result.equipment.recorded).toBe(false);
  });
});

describe('diffDesigns compatibility', () => {
  it('warns when the unit types differ', () => {
    const result = diffDesigns(
      toComparableDesign(savedAtlas, 'a'),
      toComparableDesign({ ...stockAtlas, unitType: 'Vehicle' }, 'b'),
    );
    expect(result.warnings[0]).toBe(
      'BattleMech vs Vehicle. Some fields differ by unit type.',
    );
  });

  it('says when records the editor cannot read are compared as recorded', () => {
    // These partial records fail the unit contract, so neither is normalized.
    expect(diff().warnings).toEqual([
      'Atlas AS7-X (saved) and Atlas AS7-D couldn’t open in the editor. Comparing raw records may flag equipment name differences.',
    ]);
  });
});
