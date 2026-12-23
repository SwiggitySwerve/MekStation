/**
 * Real stock records against copies saved through the editor's own
 * load and save path, with the real equipment catalog.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/stores/unitState';

import {
  diffDesigns,
  toComparableDesign,
  type IDesignDiff,
} from '@/pages-modules/compare/designDiff';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import {
  mapFamilyState,
  UnitLoaderService,
} from '@/services/units/unitLoaderService/unitLoader';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  AerospaceLocation,
  ProtoMechLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
  serializeCustomUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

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

type Dict = Record<string, unknown>;

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
const MAD_CAT = 'battlemechs/3-succession-wars/advanced/Mad Cat Prime';
const MANTICORE = 'vehicles/Manticore Heavy Tank';
const CORSAIR = 'aerospace/Corsair CSR-V12';
const AQUARIUS = 'aerospace/Aquarius Escort M1';

function stock(path: string): Dict {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units', `${path}.json`),
      'utf8',
    ),
  ) as Dict;
}

const identity = {
  id: 'custom-copy',
  chassis: 'Saved',
  variant: 'Copy',
  era: Era.DARK_AGE,
};

/** Open a stock mech in the editor, optionally edit it, and save it. */
function savedMech(
  path: string,
  edit: (state: UnitState) => UnitState = (s) => s,
): Dict {
  const state = new UnitLoaderService().mapToUnitState(
    parseUnit(stock(path)),
    true,
    { source: 'canonical', id: path },
  );
  return serializeCustomUnitState(edit(state), identity) as unknown as Dict;
}

function savedVehicle(
  path: string,
  edit: (
    state: ReturnType<typeof mapToVehicleState>,
  ) => ReturnType<typeof mapToVehicleState> = (s) => s,
): Dict {
  const state = mapToVehicleState(UnitContract.parse(stock(path)));
  return serializeCustomVehicleState(edit(state), identity) as unknown as Dict;
}

type AeroState = ReturnType<typeof mapAerospaceDefinitionToState>;
function savedAero(
  path: string,
  edit: (state: AeroState) => AeroState = (s) => s,
): Dict {
  const state = mapAerospaceDefinitionToState(
    UnitContract.parse(stock(path)) as never,
  );
  return serializeCustomAerospaceState(
    edit(state),
    identity,
  ) as unknown as Dict;
}

function compare(saved: Dict, path: string): IDesignDiff {
  return diffDesigns(
    toComparableDesign(saved, 'saved'),
    toComparableDesign(stock(path), 'stock'),
  );
}

function changes(diff: IDesignDiff) {
  return {
    stats: diff.stats.filter((row) => row.changed).map((row) => row.label),
    armor: diff.armor.filter((row) => row.changed).map((row) => row.location),
    added: diff.equipment.added,
    removed: diff.equipment.removed,
    warnings: diff.warnings,
  };
}

const UNCHANGED = {
  stats: [],
  armor: [],
  added: [],
  removed: [],
  warnings: [],
};

describe('an untouched saved copy matches its stock original', () => {
  it.each([ATLAS, LOCUST, MAD_CAT])('%s', (path) => {
    const diff = compare(savedMech(path), path);
    expect(changes(diff)).toEqual(UNCHANGED);
    expect(diff.equipment.recorded).toBe(true);
    expect(diff.equipment.unchangedCount).toBeGreaterThan(0);
  });

  it('Manticore Heavy Tank', () => {
    const diff = compare(savedVehicle(MANTICORE), MANTICORE);
    expect(changes(diff)).toEqual(UNCHANGED);
    expect(diff.armor.map((row) => row.location)).toEqual(
      expect.arrayContaining(['FRONT', 'TURRET']),
    );
  });

  it.each([CORSAIR, AQUARIUS])('%s', (path) => {
    expect(changes(compare(savedAero(path), path))).toEqual(UNCHANGED);
  });
});

describe('small-unit edits', () => {
  it('compares squad size, ground MP and armor per trooper on an Achileus', () => {
    const path = 'battlearmor/Achileus Light Battle Armor (WoB)(Sqd4)';
    const state = mapBattleArmorDefinitionToState(
      UnitContract.parse(stock(path)),
    );
    const saved = serializeCustomSmallUnitState(
      { ...state, squadSize: 5, armorPerTrooper: 4, groundMP: 2 },
      identity,
    );
    const diff = compare(saved, path);
    expect(diff.warnings).toEqual([]);
    const rows = Object.fromEntries(diff.stats.map((r) => [r.label, r]));
    expect(rows['Tonnage']).toBeUndefined();
    expect(rows['Squad Size']).toMatchObject({
      design: '5',
      base: '4',
      delta: 1,
    });
    expect(rows['Ground MP']).toMatchObject({
      design: '2',
      base: '1',
      delta: 1,
    });
    expect(rows['Armor per Trooper']).toMatchObject({
      design: '4 pts',
      base: '6 pts',
      delta: -2,
      changed: true,
    });
    expect(diff.armor).toEqual([]);
  });

  it('compares the recorded infantry platoon and its weapon separately from mounts', () => {
    const path = 'infantry/clan-field-gun-point-motorized-ac5-basic';
    const definition = UnitContract.parse(stock(path));
    const editor = mapFamilyState('infantry', definition, {
      source: 'canonical',
      family: 'infantry',
      id: definition.id,
    });
    if (editor.store !== 'infantry') throw new Error('Expected infantry');
    const saved = serializeCustomSmallUnitState(
      {
        ...editor.state,
        numberOfSquads: 4,
        platoonComposition: { ...editor.state.platoonComposition, squads: 4 },
        primaryWeapon: 'InfantryLaserRifle',
        primaryWeaponId: 'infantrylaserrifle',
      },
      identity,
    );
    const diff = compare(saved, path);
    expect(diff.warnings).toEqual([]);
    const rows = Object.fromEntries(diff.stats.map((r) => [r.label, r]));
    expect(rows['Squad Size']).toMatchObject({
      design: '5',
      base: '5',
      changed: false,
    });
    expect(rows['Squad Count']).toMatchObject({
      design: '4',
      base: '5',
      delta: -1,
    });
    expect(rows['Total Troopers']).toMatchObject({
      design: '20',
      base: '25',
      delta: -5,
    });
    expect(rows['Primary Weapon']).toMatchObject({
      design: 'InfantryLaserRifle',
      base: 'InfantryAssaultRifle',
      changed: true,
    });
    expect(rows['Armor Kit']).toMatchObject({
      design: 'Generic Infantry Kit',
      changed: false,
    });
    expect(rows['Damage Divisor']).toMatchObject({
      design: '1',
      changed: false,
    });
  });

  it('retains real tons and location armor for a Centaur ProtoMech', () => {
    const path = 'protomechs/Centaur';
    const state = mapProtoMechDefinitionToState(
      UnitContract.parse(stock(path)),
    );
    const saved = serializeCustomSmallUnitState(
      {
        ...state,
        armorByLocation: {
          ...state.armorByLocation,
          [ProtoMechLocation.TORSO]: 6,
        },
      },
      identity,
    );
    const diff = compare(saved, path);
    expect(changes(diff)).toMatchObject({
      stats: ['Total Armor'],
      armor: ['TORSO'],
      warnings: [],
    });
    expect(diff.stats.find((r) => r.label === 'Tonnage')).toMatchObject({
      design: '5t',
      base: '5t',
      changed: false,
    });
  });
});

describe('BattleMech edits', () => {
  it('compares front and rear armor at the same location separately', () => {
    const saved = savedMech(ATLAS, (state) => ({
      ...state,
      armorAllocation: {
        ...state.armorAllocation,
        [MechLocation.CENTER_TORSO]: 51,
        centerTorsoRear: 10,
      },
    }));
    const diff = compare(saved, ATLAS);
    expect(diff.armor.filter((row) => row.changed)).toEqual([
      {
        location: 'CENTER_TORSO',
        design: { front: 51, rear: 10 },
        base: { front: 47, rear: 14 },
        delta: 0,
        changed: true,
      },
    ]);
    expect(changes(diff).stats).toEqual([]);
  });

  it('lists only the locations the chassis has', () => {
    const locations = compare(savedMech(ATLAS), ATLAS).armor.map(
      (row) => row.location,
    );
    expect(locations).toHaveLength(8);
    expect(locations).not.toContain('CENTER_LEG');
  });

  it('reports a rear-mounted laser turned to face forward', () => {
    let flipped = false;
    const saved = savedMech(ATLAS, (state) => ({
      ...state,
      equipment: state.equipment.map((item) => {
        if (flipped || !item.isRearMounted) return item;
        flipped = true;
        return { ...item, isRearMounted: false };
      }),
    }));
    const { added, removed } = compare(saved, ATLAS).equipment;
    expect(added).toEqual([
      { name: 'Medium Laser', location: 'CENTER_TORSO', count: 1 },
    ]);
    expect(removed).toEqual([
      { name: 'Medium Laser', location: 'CENTER_TORSO', count: 1, rear: true },
    ]);
  });

  it('reports a removed ton of ammunition that only the critical grid lists', () => {
    let dropped = false;
    const saved = savedMech(ATLAS, (state) => ({
      ...state,
      equipment: state.equipment.filter((item) => {
        if (dropped || item.equipmentId !== 'ammo-lrm-20') return true;
        dropped = true;
        return false;
      }),
    }));
    const { added, removed } = compare(saved, ATLAS).equipment;
    expect(added).toEqual([]);
    expect(removed).toEqual([
      expect.objectContaining({ location: 'LEFT_TORSO', count: 1 }),
    ]);
    expect(removed[0].name).toMatch(/LRM.?20/);
  });
});

describe('vehicle and fighter edits', () => {
  it('compares vehicle armor by location and keeps cruise and flank MP', () => {
    const saved = savedVehicle(MANTICORE, (state) => ({
      ...state,
      armorAllocation: {
        ...state.armorAllocation,
        [VehicleLocation.TURRET]: 30,
      },
    }));
    const diff = compare(saved, MANTICORE);
    expect(diff.armor.filter((row) => row.changed)).toEqual([
      {
        location: 'TURRET',
        design: { front: 30 },
        base: { front: 42 },
        delta: -12,
        changed: true,
      },
    ]);
    const rows = Object.fromEntries(diff.stats.map((row) => [row.label, row]));
    expect(rows['Total Armor']).toMatchObject({
      design: '164 pts',
      base: '176 pts',
      changed: true,
    });
    expect(rows['Cruise MP']).toMatchObject({ design: '4', changed: false });
    expect(rows['Flank MP']).toMatchObject({ design: '6', changed: false });
    expect(rows['Walk MP']).toBeUndefined();
  });

  it('compares fighter armor by arc, thrust and fuel', () => {
    const saved = savedAero(CORSAIR, (state) => ({
      ...state,
      fuelPoints: 480,
      armorAllocation: {
        ...state.armorAllocation,
        [AerospaceLocation.NOSE]: 70,
      },
    }));
    const diff = compare(saved, CORSAIR);
    expect(changes(diff).armor).toEqual(['NOSE']);
    expect(changes(diff).stats).toEqual(['Fuel', 'Total Armor']);
    const rows = Object.fromEntries(diff.stats.map((row) => [row.label, row]));
    expect(rows['Safe Thrust']).toMatchObject({ design: '6', changed: false });
    expect(rows['Structural Integrity']).toMatchObject({ design: '6' });
  });
});
