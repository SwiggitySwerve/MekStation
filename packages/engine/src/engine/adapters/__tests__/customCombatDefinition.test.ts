import { parseCustomCombatDefinition } from '@/services/units/customCombatDefinition';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { customCombatSnapshotSchema } from '@/types/contracts/CustomCombatSnapshot';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { FiringArc } from '@/types/gameplay/HexGridInterfaces';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { adaptUnit } from '../CompendiumAdapter';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: jest.fn().mockResolvedValue(null),
  }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn(), getVersion: jest.fn() },
}));

const saved = {
  ...atlas,
  id: 'custom-workbench-atlas',
  variant: 'Workbench',
  armor: {
    ...atlas.armor,
    allocation: { ...atlas.armor.allocation, LEFT_ARM: 30 },
  },
  equipment: [...atlas.equipment, { id: 'medium-laser', location: 'HEAD' }],
};

beforeEach(() => jest.mocked(customUnitApiService.getById).mockReset());

it('uses the saved construction and exact custom identity instead of a stock fallback', async () => {
  jest.mocked(customUnitApiService.getById).mockResolvedValue(saved as never);
  const adapted = await adaptUnit(saved.id, { side: GameSide.Player });
  expect(adapted).toMatchObject({
    id: saved.id,
    armor: { left_arm: 30 },
    heatSinks: 20,
    walkMP: 3,
    runMP: 5,
  });
  expect(adapted?.weapons.length).toBeGreaterThan(atlas.equipment.length);
  expect(Object.keys(adapted?.ammo ?? {}).length).toBeGreaterThan(0);
  expect(adapted?.customUnitDefinition).toMatchObject({
    id: saved.id,
    unitType: 'BattleMech',
    configuration: 'Biped',
  });
  expect(adapted?.customUnitDefinition).not.toHaveProperty('fluff');
  expect(customUnitApiService.getById).toHaveBeenCalledWith(saved.id);
});

it('fires the arm weapons of a saved design to their own side', async () => {
  // The editor saves the location names, the catalog the enum keys. An arm
  // fires in front and to its own side: Mek.java:2654-2663 (48fcb2f64).
  const names: Readonly<Record<string, string>> = {
    HEAD: 'Head',
    LEFT_ARM: 'Left Arm',
    RIGHT_ARM: 'Right Arm',
    LEFT_TORSO: 'Left Torso',
    RIGHT_TORSO: 'Right Torso',
    CENTER_TORSO: 'Center Torso',
    LEFT_LEG: 'Left Leg',
    RIGHT_LEG: 'Right Leg',
  };
  jest.mocked(customUnitApiService.getById).mockResolvedValue({
    ...saved,
    equipment: atlas.equipment.map((item) => ({
      ...item,
      location: names[item.location],
    })),
    criticalSlots: Object.fromEntries(
      Object.entries(atlas.criticalSlots).map(([location, slots]) => [
        names[location],
        slots,
      ]),
    ),
  } as never);
  const adapted = await adaptUnit(saved.id);
  const arcs = new Map(
    adapted?.weapons.map((weapon) => [weapon.id, weapon.mountingArcs]),
  );
  expect(arcs.get(`${saved.id}-medium-laser-1`)).toEqual([
    FiringArc.Front,
    FiringArc.Left,
  ]);
  expect(arcs.get(`${saved.id}-medium-laser-2`)).toEqual([
    FiringArc.Front,
    FiringArc.Right,
  ]);
  expect(arcs.get(`${saved.id}-ac-20-1`)).toEqual([FiringArc.Front]);
  expect(arcs.get(`${saved.id}-medium-laser-4`)).toEqual([FiringArc.Rear]);
});

it.each([
  null,
  { ...saved, movement: undefined },
  { ...saved, configuration: 'QuadVee' },
  { ...saved, unitType: 'OmniMech' },
  { ...saved, id: 'custom-other-id' },
])(
  'refuses missing or unsupported saved combat construction',
  async (definition) => {
    jest
      .mocked(customUnitApiService.getById)
      .mockResolvedValue(definition as never);
    await expect(adaptUnit(saved.id)).rejects.toThrow(/custom|saved/i);
  },
);

it('refuses the vehicle-only engine types on the recorded snapshot', () => {
  // The shared generated engine enum also serves vehicles (BLKFile.java:88,90:
  // NONE = 8, STEAM = 10). A BattleMech snapshot must still refuse them.
  const projected = parseCustomCombatDefinition(saved, saved.id);
  if (!projected || !('engine' in projected)) {
    throw new Error('expected a valid custom combat snapshot');
  }
  for (const type of ['NONE', 'STEAM']) {
    const engine = { ...projected.engine, type };
    expect(
      customCombatSnapshotSchema.safeParse({ ...projected, engine }).success,
    ).toBe(false);
    expect(
      parseCustomCombatDefinition({ ...saved, engine }, saved.id),
    ).toBeNull();
  }
});

it('keeps BLK source qualifiers out of the recorded BattleMech snapshot', () => {
  // UL-06a declares vehicle/aerospace source qualifiers on the shared unit
  // schema. A recorded custom BattleMech must not start carrying them: older
  // builds reject unknown keys in GameCreated (`.strict()`).
  const projected = parseCustomCombatDefinition(
    { ...saved, isOmni: false },
    saved.id,
  );
  if (!projected || !('engine' in projected)) {
    throw new Error('expected a valid custom combat snapshot');
  }
  expect('isOmni' in projected).toBe(false);
  for (const [key, value] of [
    ['isOmni', false],
    ['fuel', 10],
    ['fuelType', 'PETROCHEMICALS'],
    ['isTrailer', true],
    ['clanEngine', false],
    ['transporters', ['troopspace:2.0']],
    ['internalType', -1],
    ['structuralTechRating', 3],
    ['engineTechRating', 3],
    ['armorTechRating', 3],
    ['baseChassisTurretWeight', 1],
    ['baseChassisTurret2Weight', 1],
    ['baseChassisSponsonPintleWeight', 1],
    ['baseChassisFireConWeight', 1],
    ['omniPodHeatSinks', 2],
    ['weaponQuirks', { 'RA:4:ISLargePulseLaser': ['accurate'] }],
  ] as const) {
    expect(
      customCombatSnapshotSchema.safeParse({ ...projected, [key]: value })
        .success,
    ).toBe(false);
  }
});

it('records exactly the 22 BattleMech construction keys', () => {
  // The snapshot omits shared-schema fields by name (BLK source qualifiers and
  // library metadata). Pin the resulting key set so a new shared-schema field
  // cannot widen recorded GameCreated snapshots without a deliberate change.
  // Widened 21 -> 22 per C4 inclusion ruling for optional true-only
  // riscHeatSinkOverrideKit (MegaMek 48fcb2f64 HeatResolver.java:718-720,753+;
  // MtfFile.java:277-282,313; Mek.java:5326-5330,6619-6625).
  expect(Object.keys(customCombatSnapshotSchema.shape).sort()).toEqual([
    'armor',
    'chassis',
    'cockpit',
    'configuration',
    'criticalSlots',
    'engine',
    'equipment',
    'era',
    'gyro',
    'heatSinks',
    'id',
    'model',
    'movement',
    'quirks',
    'riscHeatSinkOverrideKit',
    'rulesLevel',
    'structure',
    'techBase',
    'tonnage',
    'unitType',
    'variant',
    'year',
  ]);
});

it('allows exactly the eleven BattleMech engine types on the recorded snapshot', () => {
  // The snapshot narrows the shared engine enum with a denylist; pin the result
  // so a new vehicle engine in the shared enum cannot widen it unnoticed.
  expect(
    [...customCombatSnapshotSchema.shape.engine.shape.type.options].sort(),
  ).toEqual(
    [
      'BATTERY',
      'CLAN_XL',
      'COMPACT',
      'FISSION',
      'FLYWHEEL',
      'FUEL_CELL',
      'FUSION',
      'ICE',
      'LIGHT',
      'XL',
      'XXL',
    ].sort(),
  );
});

it('rejects unknown nested construction keys on the recorded snapshot', () => {
  const projected = parseCustomCombatDefinition(saved, saved.id);
  if (!projected || !('engine' in projected)) {
    throw new Error('expected a valid custom combat snapshot');
  }
  expect(
    customCombatSnapshotSchema.safeParse({
      ...projected,
      engine: { ...projected.engine, extra: true },
    }).success,
  ).toBe(false);
  expect(
    customCombatSnapshotSchema.safeParse({
      ...projected,
      structure: { type: 'STANDARD', extra: true },
    }).success,
  ).toBe(false);
  expect(
    customCombatSnapshotSchema.safeParse({
      ...projected,
      heatSinks: { type: 'SINGLE', count: 20, extra: true },
    }).success,
  ).toBe(false);
  expect(
    customCombatSnapshotSchema.safeParse({
      ...projected,
      movement: { walk: 3, jump: 0, unrecorded: true },
    }).success,
  ).toBe(false);
  expect(
    customCombatSnapshotSchema.safeParse({
      ...projected,
      armor: {
        type: 'STANDARD',
        allocation: { LEFT_ARM: { front: 30, rear: 0, unrecorded: true } },
      },
    }).success,
  ).toBe(false);
  expect(
    customCombatSnapshotSchema.safeParse({
      ...projected,
      equipment: [{ id: 'medium-laser', location: 'LEFT_ARM', extra: true }],
    }).success,
  ).toBe(false);
});

describe('assigned custom construction', () => {
  it('distinguishes missing history, an unavailable service and invalid saved data', async () => {
    const { customCombatVersionReader } =
      await import('@/services/units/customCombatVersionReader');
    const get = jest.mocked(customUnitApiService.getVersion);
    const reader = customCombatVersionReader(4);
    get.mockResolvedValueOnce(null);
    await expect(reader(saved.id)).rejects.toThrow(/version 4 is missing\.$/);
    get.mockRejectedValueOnce(new Error('Network unavailable'));
    await expect(reader(saved.id)).rejects.toThrow(
      /Could not read .* version 4/,
    );
    get.mockResolvedValueOnce({ version: 5, data: saved } as never);
    await expect(reader(saved.id)).rejects.toThrow(
      /version 4 .*different revision/,
    );
    get.mockResolvedValueOnce({ version: 4, data: {} } as never);
    await expect(reader(saved.id)).rejects.toThrow(
      /version 4 is invalid or unsupported/,
    );
  });

  it('uses the row identity while leaving the originally submitted document intact', async () => {
    const { readCustomRevisionData } =
      await import('@/services/units/customCombatRevision');
    const row = {
      unitId: saved.id,
      version: 1,
      data: JSON.stringify({ ...saved, id: 'editing-tab' }),
    };
    expect(readCustomRevisionData(row, saved.id, 1)).toEqual(saved);
    expect(JSON.parse(row.data).id).toBe('editing-tab');
    expect(readCustomRevisionData(row, saved.id, 2)).toBeNull();
    expect(readCustomRevisionData(row, 'custom-other', 1)).toBeNull();
    for (const data of ['[]', 'null', '{', 'true']) {
      expect(readCustomRevisionData({ ...row, data }, saved.id, 1)).toBeNull();
    }
  });

  it('reads only the assigned version and refuses a mismatched, missing or malformed response', async () => {
    const { customCombatVersionReader } =
      await import('@/services/units/customCombatVersionReader');
    const get = jest.mocked(customUnitApiService.getVersion);
    const reader = customCombatVersionReader(1);
    get.mockResolvedValueOnce({ version: 1, data: saved } as never);
    const unit = await adaptUnit(saved.id, {}, reader);
    expect(unit?.armor.left_arm).toBe(30);
    expect(get).toHaveBeenCalledWith(saved.id, 1);
    for (const row of [
      null,
      { version: 2, data: saved },
      { version: 1, data: { ...saved, id: 'custom-other' } },
      { version: 1, data: { id: saved.id } },
    ]) {
      get.mockResolvedValueOnce(row as never);
      await expect(reader(saved.id)).rejects.toThrow(/version 1/);
    }
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
    get.mockClear();
    for (const invalid of [0, 1.5, Number.MAX_SAFE_INTEGER + 1])
      await expect(
        customCombatVersionReader(invalid)(saved.id),
      ).rejects.toThrow(/version/);
    expect(get).not.toHaveBeenCalled();
  });
});
