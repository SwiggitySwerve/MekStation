/** Vehicles, aircraft and battle armor fight with their weapon quirks. */
import { gameUnitSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { UnitContract } from '@/types/contracts';
import {
  projectCustomCombatSnapshot,
  recordedCustomCombatSnapshotSchema,
} from '@/types/contracts/CustomCombatSnapshot';
import { GameEventType, GameSide } from '@/types/gameplay';
import { Era } from '@/types/temporal/Era';
import {
  serializeCustomAerospaceState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer.smallUnits';

import type { IAdaptedUnit } from '../types';
import type { CatalogUnitFile } from './catalogBattle';

import {
  adapted,
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      jest
        .requireActual<typeof import('node:fs')>('node:fs')
        .readFileSync(
          `${process.cwd()}/public/data/equipment/official/${file}`,
          'utf8',
        ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

type Quirked = CatalogUnitFile & {
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
};

const quirked = (family: string) =>
  catalogUnitFiles(family).filter(
    (file) => (readCatalogUnit(file) as Quirked).weaponQuirks,
  );

const plain = (name: string) =>
  name
    .replace(/^(IS|CL)/, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();

/** Each quirked weapon as `name: quirks`, sorted. */
const quirksOf = (unit: IAdaptedUnit) =>
  unit.weapons
    .filter(({ id }) => unit.weaponQuirks?.[id])
    .map(
      (weapon) =>
        `${plain(weapon.name)}: ${unit.weaponQuirks![weapon.id].join()}`,
    )
    .sort();

it.each([
  ['vehicles', 32],
  ['aerospace', 10],
  ['battlearmor', 42],
])(
  'gives every quirked weapon of the catalog %s its quirks (%i units)',
  (family, count) => {
    const files = quirked(family);
    expect(files).toHaveLength(count);
    for (const file of files) {
      const stated = (readCatalogUnit(file) as Quirked).weaponQuirks!;
      const unit = adapted(file, GameSide.Player, 'unit');
      expect([file, Object.values(unit.weaponQuirks ?? {}).sort()]).toEqual([
        file,
        Object.values(stated).sort(),
      ]);
    }
  },
);

it('quirks the weapon in the named slot, not its neighbors', () => {
  const unit = adapted(
    'vehicles/Soarece Superheavy MBT',
    GameSide.Player,
    'unit',
  );
  expect(quirksOf(unit)).toEqual(['ac2: accurate']);
});

/** The to-hit modifiers of each declared weapon, fired at six hexes. */
function declared(file: string) {
  const { session, attacker, fire } = catalogBattle(file, 3);
  const ids = attacker.weapons
    .filter(({ id }) => attacker.weaponQuirks?.[id]?.includes('accurate'))
    .map(({ id }) => id);
  const { events } = fire([ids[0]], [6, 6]);
  return {
    session,
    attacker,
    modifiers: events.flatMap((event) =>
      event.type === GameEventType.AttackDeclared
        ? (event.payload as { modifiers: { name: string; value: number }[] })
            .modifiers
        : [],
    ),
  };
}

it.each([
  'vehicles/Shillelagh Missile Tank (Original)',
  'aerospace/Aquila AQA-1M',
  'battlearmor/TinStar BattleArmor (Sqd4)',
])('%s fires its Accurate weapon at -1, and the log says so', (file) => {
  const { session, attacker, modifiers } = declared(file);
  expect(modifiers).toContainEqual(
    expect.objectContaining({ name: 'Accurate Weapon', value: -1 }),
  );
  const recorded = session
    .getSession()
    .units.find(({ id }) => id === attacker.id);
  expect(gameUnitSchema.parse(recorded).weaponQuirks).toEqual(
    attacker.weaponQuirks,
  );
});

it.each([
  ['no_cooling', 3],
  ['imp_cooling', 1],
])('an aircraft heats its %s gauss rifle by %i', (quirk, heat) => {
  const source = readCatalogUnit('aerospace/Aquila AQA-1M');
  const { session, attacker, fire } = catalogBattle(
    {
      ...source,
      weaponQuirks: { 'NOS:0:ISLightGaussRifle': [quirk] },
    } as CatalogUnitFile,
    3,
  );
  const [gauss] = attacker.weapons.filter(({ name }) => /gauss/i.test(name));
  fire([gauss.id], [6, 6]);
  session.advancePhase();
  session.advancePhase();
  const generated = session
    .getSession()
    .events.flatMap((event) =>
      event.type === GameEventType.HeatGenerated
        ? [event.payload as { unitId: string; amount: number; source: string }]
        : [],
    )
    .filter(
      ({ unitId, source }) => unitId === attacker.id && source === 'firing',
    );
  expect(generated.map(({ amount }) => amount)).toEqual([heat]);
});

it('a flanking VTOL or an aircraft gets nothing from Stable Weapon', () => {
  // ComputeAbilityMods.java:87-89 counts only MOVE_RUN; a flying VTOL moves
  // MOVE_VTOL_RUN (MoveStep.java:2520-2526) and aircraft use thrust.
  const stable = (file: string, key: string) =>
    Object.values(
      adapted(
        {
          ...readCatalogUnit(file),
          weaponQuirks: { [key]: ['stable_weapon'] },
        } as CatalogUnitFile,
        GameSide.Player,
        'unit',
      ).weaponQuirks ?? {},
    );
  expect(
    stable('vehicles/Red Kite Attack VTOL', 'FR:0:CLMediumChemicalLaser'),
  ).toEqual([]);
  expect(stable('aerospace/Aquila AQA-1M', 'NOS:0:ISLightGaussRifle')).toEqual(
    [],
  );
  expect(
    stable('vehicles/Sea Hunter Maritime Tank', 'FR:0:Enhanced LRM 10'),
  ).toEqual([['stable_weapon']]);
});

it('leaves cooling quirks off a unit that keeps no heat', () => {
  for (const [file, key] of [
    ['vehicles/Skulker Wheeled Scout Tank Mk II', 'FR:0:Medium Laser'],
    ['battlearmor/TinStar BattleArmor (Sqd4)', 'Squad:2:ISBASupportPPC'],
  ]) {
    const unit = adapted(
      {
        ...readCatalogUnit(file),
        weaponQuirks: { [key]: ['no_cooling', 'accurate'] },
      } as CatalogUnitFile,
      GameSide.Player,
      'unit',
    );
    expect(Object.values(unit.weaponQuirks ?? {})).toEqual([['accurate']]);
  }
});

it.each([
  // 5 of each total is the Suzaku's PPC capacitors; the system makes 2.
  [['no_cooling'], 9],
  [[], 7],
])('a laser anti-missile system with %j heats the aircraft %i', (q, heat) => {
  // The catalog Suzaku mounts it aft; in the nose it covers the attacker.
  const source = readCatalogUnit('aerospace/Suzaku SU-14') as unknown as {
    equipment: { id: string; location: string }[];
  };
  const suzaku = {
    ...source,
    equipment: source.equipment.map((row) =>
      row.id === 'islaserantimissilesystem'
        ? { ...row, location: 'NOSE' }
        : row,
    ),
    weaponQuirks: { 'NOS:1:ISLaserAntiMissileSystem': q },
  } as unknown as CatalogUnitFile;
  const { session, attacker, fire } = catalogBattle(
    'vehicles/Shillelagh Missile Tank (Original)',
    6,
    suzaku,
  );
  const [lrm] = attacker.weapons.filter(({ name }) => /lrm/i.test(name));
  fire([lrm.id], [6, 6]);
  session.advancePhase();
  session.advancePhase();
  const generated = session
    .getSession()
    .events.flatMap((event) =>
      event.type === GameEventType.HeatGenerated
        ? [event.payload as { unitId: string; amount: number; source: string }]
        : [],
    )
    .filter(({ unitId, source }) => unitId === 'target' && source === 'firing');
  expect(generated.map(({ amount }) => amount)).toEqual([heat]);
});

/** The library document of the editor's copy of a catalog unit. */
function savedCopy(file: string): Record<string, unknown> {
  const definition = UnitContract.parse(readCatalogUnit(file));
  const identity = (state: { chassis: string; model: string }) => ({
    id: 'custom-copy',
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
  const family = file.split('/')[0];
  const save = () => {
    if (family === 'vehicles') {
      const state = mapToVehicleState(readCatalogUnit(file) as never);
      return serializeCustomVehicleState(state, identity(state));
    }
    if (family === 'aerospace') {
      const state = mapAerospaceDefinitionToState(definition as never);
      return serializeCustomAerospaceState(state as never, identity(state));
    }
    const state = mapBattleArmorDefinitionToState(definition);
    return serializeCustomSmallUnitState(state, identity(state));
  };
  return JSON.parse(JSON.stringify(save()));
}

const asUnit = (snapshot: unknown) =>
  adapted(snapshot as CatalogUnitFile, GameSide.Player, 'unit');

it.each([
  'vehicles/Soarece Superheavy MBT',
  'vehicles/Red Kite Attack VTOL',
  'aerospace/Aquila AQA-1M',
  'aerospace/Intrepid Assault Craft (2331)',
  'battlearmor/TinStar BattleArmor (Sqd4)',
  'battlearmor/Marauder Battle Armor (Sqd4)',
])('fights a saved %s with its weapon quirks', (file) => {
  const snapshot = projectCustomCombatSnapshot(savedCopy(file));
  if (!snapshot) throw new Error('Expected a combat snapshot');
  const original = adapted(file, GameSide.Player, 'unit');

  expect(quirksOf(original).length).toBeGreaterThan(0);
  expect(quirksOf(asUnit(snapshot))).toEqual(quirksOf(original));

  const { weaponQuirks: _later, ...earlier } = snapshot as unknown as Record<
    string,
    unknown
  >;
  const read = recordedCustomCombatSnapshotSchema.parse(earlier);
  expect(JSON.stringify(read)).toBe(JSON.stringify(earlier));
  expect(asUnit(read).weaponQuirks).toBeUndefined();
});
