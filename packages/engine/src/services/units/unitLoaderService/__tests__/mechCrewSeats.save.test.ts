/**
 * Authored Tripod/QuadVee crew seats survive the serializer, unit contract and
 * production loader. The SQLite custom_units row is covered in
 * packages/server/src/services/units/__tests__/UnitRepository.mechCrewSeats.save.test.ts.
 */

import { CockpitType } from '@/types/construction/CockpitType';
import { UnitContract } from '@/types/contracts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { getUnitLibraryFingerprint } from '@/unit-editor/unitEditSnapshot';

import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';
import { seats, stateFor, save } from './mechCrewSeats.save.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn() },
}));

describe('crew seats in the saved unit record', () => {
  it('serializes seats for a Tripod and the contract accepts them', () => {
    const saved = save(stateFor(MechConfiguration.TRIPOD, 105, seats));
    expect(saved.crewSeats).toEqual(seats);
    expect(UnitContract.safeParse(saved).success).toBe(true);
  });

  it('omits the field for a unit without authored seats, so older records are unchanged', () => {
    const saved = save(stateFor(MechConfiguration.TRIPOD, 105));
    expect(saved).not.toHaveProperty('crewSeats');
  });

  it('does not save seats on a configuration that has none', () => {
    const saved = save(stateFor(MechConfiguration.BIPED, 50, seats));
    expect(saved).not.toHaveProperty('crewSeats');
  });

  it.each([
    ['skill above the pinned maximum', { gunnery: 9 }],
    ['negative skill', { piloting: -1 }],
    ['slot beyond the native seats', { slotIndex: 3 }],
    ['empty name', { name: '' }],
    ['per-seat Edge', { edge: 1 }],
  ])('rejects a %s', (_label, patch) => {
    const saved = save(stateFor(MechConfiguration.TRIPOD, 105, seats));
    expect(
      UnitContract.safeParse({
        ...saved,
        crewSeats: [{ ...seats[0], ...patch }],
      }).success,
    ).toBe(false);
  });

  it('reopens the seats through the loader, and a record without them reopens blank', () => {
    const loader = new UnitLoaderService();
    const reopened = loader.mapToUnitState(
      parseUnit(save(stateFor(MechConfiguration.TRIPOD, 105, seats))),
      false,
    );
    expect(reopened.crewSeats).toEqual(seats);
    const legacy = loader.mapToUnitState(
      parseUnit(save(stateFor(MechConfiguration.TRIPOD, 105))),
      false,
    );
    expect(legacy).not.toHaveProperty('crewSeats');
  });

  it('keeps the pilot and the commander of a command console', () => {
    const crew = [seats[0], { ...seats[1], slotIndex: 1 }];
    const saved = save({
      ...stateFor(MechConfiguration.BIPED, 50, crew),
      cockpitType: CockpitType.COMMAND_CONSOLE,
    });
    expect(UnitContract.safeParse(saved).success).toBe(true);
    const reopened = new UnitLoaderService().mapToUnitState(
      parseUnit(saved),
      false,
    );
    expect(reopened.crewSeats).toEqual(crew);
  });

  it('changes the library fingerprint when a seat changes', () => {
    const base = stateFor(MechConfiguration.QUADVEE, 30, [seats[0]]);
    const renamed = stateFor(MechConfiguration.QUADVEE, 30, [
      { ...seats[0], name: 'Someone Else' },
    ]);
    expect(getUnitLibraryFingerprint(base)).not.toBe(
      getUnitLibraryFingerprint(renamed),
    );
  });
});
