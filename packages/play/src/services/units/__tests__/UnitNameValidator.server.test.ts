import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { unitNameValidator } from '@/services/units/UnitNameValidator';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: async () => [] }),
}));
jest.mock('@/services/units/CustomUnitService', () => ({
  getCustomUnitService: () => ({ list: async () => [] }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { list: jest.fn() },
}));

it('does not declare a name available when the library cannot be checked', async () => {
  jest
    .mocked(customUnitApiService.list)
    .mockRejectedValue(new Error('Library unavailable'));
  await expect(
    unitNameValidator.validateUnitName('Own', 'OWN-1'),
  ).rejects.toThrow('Library unavailable');
});
