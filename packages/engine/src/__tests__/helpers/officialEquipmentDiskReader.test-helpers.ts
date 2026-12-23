import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Stand-in for `EquipmentFileReader.readJsonFile` that serves the committed
 * official catalog from disk, so a jsdom test can complete a real registry
 * load without an HTTP server. Use it from a mock factory:
 *
 *   jest.mock('@/services/equipment/EquipmentFileReader', () => ({
 *     readJsonFile: jest.requireActual(
 *       '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
 *     ).readOfficialEquipmentJson,
 *   }));
 */
export async function readOfficialEquipmentJson(
  filePath: string,
): Promise<unknown> {
  return JSON.parse(
    readFileSync(
      path.join(process.cwd(), 'public/data/equipment/official', filePath),
      'utf8',
    ),
  );
}
