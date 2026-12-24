/**
 * Roadmap 1.2 (preserve-design-and-campaign-unit-identity): a vehicle save
 * writes back the movement and armor facts its source stated. An explicit
 * zero stays zero, an absent fact stays absent, and the editor's own edits
 * are written as edited, through save, reopen and a second save and reopen.
 */
import * as fs from 'fs';
import * as path from 'path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  projectCustomCombatSnapshot,
  recordedCustomCombatSnapshotSchema,
} from '@/types/contracts/CustomCombatSnapshot';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { mapToVehicleState } from '../vehicleMapping';
import {
  manticore,
  save,
  twice,
} from './vehicleMapping.sourcePresence.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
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
    expect(recorded).toHaveProperty('movement', { cruiseMP: 4, flankMP: 6 });
    expect(recorded).not.toHaveProperty('movement.jumpMP');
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
