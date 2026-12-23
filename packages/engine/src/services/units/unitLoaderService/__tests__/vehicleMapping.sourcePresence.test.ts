/**
 * Roadmap 1.2 (preserve-design-and-campaign-unit-identity): a vehicle save
 * writes back the movement and armor facts its source stated. An explicit
 * zero stays zero, an absent fact stays absent, and the editor's own edits
 * are written as edited, through save, reopen and a second save and reopen.
 */
import * as fs from 'fs';
import * as path from 'path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { createVehicleStore } from '@/stores/useVehicleStore';
import {
  clearAllVehicleStores,
  hydrateOrCreateVehicle,
} from '@/stores/vehicleStoreRegistry';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  projectCustomCombatSnapshot,
  recordedCustomCombatSnapshotSchema,
} from '@/types/contracts/CustomCombatSnapshot';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { mapToVehicleState } from '../vehicleMapping';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

type Definition = {
  movement: Record<string, number>;
  armor: { byLocation: Record<string, number> };
} & Record<string, unknown>;

const manticore = (): Definition =>
  JSON.parse(
    fs.readFileSync(
      path.join(
        process.cwd(),
        'public/data/units/vehicles/Manticore Heavy Tank.json',
      ),
      'utf8',
    ),
  );

/** Library save as JSON, as the custom-unit route stores it. */
function save(state: VehicleState): Definition {
  return JSON.parse(
    JSON.stringify(
      serializeCustomVehicleState(state, {
        id: 'source-presence',
        chassis: state.chassis,
        variant: state.model,
        era: Era.LATE_SUCCESSION_WARS,
      }),
    ),
  );
}

/** First save, reopen, unedited second save, reopen: both saves returned. */
function twice(state: VehicleState): [Definition, Definition] {
  const first = save(state);
  const second = save(mapToVehicleState(first));
  // The second save reopens too.
  mapToVehicleState(second);
  return [first, second];
}

function edit(
  source: Definition,
  change: (store: ReturnType<typeof createVehicleStore>) => void,
): VehicleState {
  const store = createVehicleStore(mapToVehicleState(source));
  change(store);
  return store.getState();
}

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
afterEach(() => {
  clearAllVehicleStores();
  localStorage.clear();
});

describe('stated jump MP', () => {
  it.each([
    ['an explicit zero', 0],
    ['a nonzero value', 2],
  ])('keeps %s', (_label, jumpMP) => {
    const source = manticore();
    source.movement = { ...source.movement, jumpMP };
    for (const saved of twice(mapToVehicleState(source)))
      expect(saved.movement).toEqual({ cruiseMP: 4, flankMP: 6, jumpMP });
  });

  it('keeps an absent value absent', () => {
    const source = manticore();
    const { jumpMP: _absent, ...movement } = source.movement;
    source.movement = movement;
    for (const saved of twice(mapToVehicleState(source)))
      expect(saved.movement).toEqual({ cruiseMP: 4, flankMP: 6 });
  });

  it('projects zero to the existing combat default without widening recorded movement', () => {
    const source = manticore();
    const saved = { ...save(mapToVehicleState(source)), id: 'custom-jump' };
    expect(saved.movement.jumpMP).toBe(0);
    const recorded = projectCustomCombatSnapshot(saved);
    expect(recorded?.movement).toEqual({ cruiseMP: 4, flankMP: 6 });
    expect(recordedCustomCombatSnapshotSchema.safeParse(recorded).success).toBe(
      true,
    );
    expect(
      recordedCustomCombatSnapshotSchema.safeParse({
        ...recorded,
        movement: saved.movement,
      }).success,
    ).toBe(false);
    expect(
      projectCustomCombatSnapshot({
        ...saved,
        movement: { ...saved.movement, jumpMP: 2 },
      }),
    ).toBeNull();
    expect(
      projectCustomCombatSnapshot({
        ...saved,
        movement: { ...saved.movement, unrecorded: 1 },
      }),
    ).toBeNull();
  });

  it('keeps the stated value beside an edited cruise MP', () => {
    const source = manticore();
    source.movement = { ...source.movement, jumpMP: 2 };
    const state = edit(source, (store) => store.getState().setCruiseMP(5));
    for (const saved of twice(state))
      expect(saved.movement).toEqual({ cruiseMP: 5, flankMP: 8, jumpMP: 2 });
  });
});

describe('stated armor locations', () => {
  it('writes only the locations the source states', () => {
    const source = manticore();
    for (const saved of twice(mapToVehicleState(source)))
      expect(saved.armor.byLocation).toEqual(source.armor.byLocation);
  });

  it('keeps explicit zero locations', () => {
    const source = manticore();
    source.armor.byLocation = {
      ...source.armor.byLocation,
      BODY: 0,
      TURRET_2: 0,
    };
    for (const saved of twice(mapToVehicleState(source)))
      expect(saved.armor.byLocation).toEqual(source.armor.byLocation);
  });

  it('writes edited armor, including a stated location edited to zero', () => {
    const source = manticore();
    const state = edit(source, (store) => {
      store.getState().setLocationArmor(VehicleLocation.FRONT, 40);
      store.getState().setLocationArmor(VehicleLocation.REAR, 0);
    });
    for (const saved of twice(state))
      expect(saved.armor.byLocation).toEqual({
        ...source.armor.byLocation,
        FRONT: 40,
        REAR: 0,
      });
  });

  it('writes a second turret the editor installs, before it has armor', () => {
    const source = manticore();
    const state = edit(source, (store) =>
      store.getState().setHasSecondaryTurret(true),
    );
    for (const saved of twice(state))
      expect(saved.armor.byLocation).toEqual({
        ...source.armor.byLocation,
        TURRET_2: 0,
      });
  });

  it('writes the rotor of a design changed to a VTOL', () => {
    const source = manticore();
    const state = edit(source, (store) =>
      store.getState().setMotionType(GroundMotionType.VTOL),
    );
    expect(save(state).armor.byLocation).toHaveProperty('ROTOR', 0);
  });

  it('never drops armored points from a location outside the stated set', () => {
    const state = mapToVehicleState(manticore());
    const saved = save({
      ...state,
      sourceArmorLocations: state.sourceArmorLocations?.filter(
        (location) => location !== 'Front',
      ),
    });
    expect(saved.armor.byLocation.FRONT).toBe(42);
  });

  it('keeps stated facts through a browser draft restore', () => {
    const source = manticore();
    source.movement = { ...source.movement, jumpMP: 2 };
    const opened = edit(source, (store) => store.getState().markModified());
    const restored = hydrateOrCreateVehicle(opened.id, {
      name: 'Restored',
      tonnage: opened.tonnage,
      techBase: TechBase.INNER_SPHERE,
    }).getState();
    expect(restored.chassis).toBe(opened.chassis);
    const saved = save(restored);
    expect(saved.movement).toEqual({ cruiseMP: 4, flankMP: 6, jumpMP: 2 });
    expect(saved.armor.byLocation).toEqual(source.armor.byLocation);
  });

  it('writes every location of a new design, as before', () => {
    const state = createDefaultVehicleState({
      name: 'New Tank',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    expect(Object.keys(save(state).armor.byLocation).sort()).toEqual([
      'BODY',
      'FRONT',
      'LEFT',
      'REAR',
      'RIGHT',
      'TURRET',
      'TURRET_2',
    ]);
    expect(save(state).movement).toEqual({ cruiseMP: 4, flankMP: 6 });
  });
});
