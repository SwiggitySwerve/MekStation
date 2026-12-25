/**
 * Stand-in for `EquipmentFileReader.readJsonFile` that asks `global.fetch`, so
 * a test can serve its own lists, or fail some, through a mocked fetch. A list
 * that cannot be read is null, as in the real reader. Use it from a mock
 * factory:
 *
 *   jest.mock('@/services/equipment/EquipmentFileReader', () => ({
 *     readJsonFile: jest.requireActual(
 *       '@/__tests__/helpers/equipmentFetchReader.test-helpers',
 *     ).fetchEquipmentJson,
 *   }));
 */
export async function fetchEquipmentJson(
  filePath: string,
  basePath: string,
): Promise<unknown> {
  try {
    const response = await fetch(`${basePath}/${filePath}`);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
