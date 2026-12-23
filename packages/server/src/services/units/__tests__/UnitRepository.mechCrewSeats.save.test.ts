/**
 * Authored Tripod/QuadVee crew seats survive the real save path: serializer,
 * unit contract, SQLite custom_units row and the production loader.
 */
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  seats,
  stateFor,
  save,
} from '@/services/units/unitLoaderService/__tests__/mechCrewSeats.save.test-helpers';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitRepository } from '@/services/units/UnitRepository';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn() },
}));

describe('crew seats in the saved unit record', () => {
  it.each([
    [MechConfiguration.TRIPOD, 105],
    [MechConfiguration.QUADVEE, 30],
  ])(
    'persists %s seats in SQLite and reopens them through the production loader',
    async (configuration, tonnage) => {
      getSQLiteService({ path: ':memory:' }).initialize();
      try {
        const crewSeats =
          configuration === MechConfiguration.QUADVEE
            ? [
                seats[0],
                { slotIndex: 1, name: 'Gunner Gil', gunnery: 2, piloting: 7 },
              ]
            : [...seats];
        const state = stateFor(configuration, tonnage, crewSeats);
        const repository = new UnitRepository();
        const created = repository.create({
          chassis: 'Crew Fixture',
          variant: 'CF-1',
          data: { ...save(state) },
        });
        if (!created.success) throw new Error(created.error.message);
        jest
          .mocked(customUnitApiService.getById)
          .mockResolvedValue(
            JSON.parse(repository.getById(created.data.id)!.data),
          );
        const loaded = await new UnitLoaderService().loadCustomUnit(
          created.data.id,
        );
        if (!loaded.success || !loaded.state)
          throw new Error(JSON.stringify(loaded));
        expect(loaded.state.crewSeats).toEqual(crewSeats);
        expect(loaded.state.configuration).toBe(configuration);
      } finally {
        resetSQLiteService();
      }
    },
  );
});
