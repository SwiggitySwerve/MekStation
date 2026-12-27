/**
 * Disk-backed stand-ins the miniature suites share. Each suite keeps its own
 * `jest.mock` calls and requires these inside the factories.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** `EquipmentFileReader` over the committed equipment records. */
export function equipmentFileReaderMock() {
  return {
    readJsonFile: async (file: string) =>
      JSON.parse(
        readFileSync(
          join(process.cwd(), 'public/data/equipment/official', file),
          'utf8',
        ),
      ),
  };
}

/** `CanonicalUnitService` whose lookups come from the Node service. */
export function canonicalUnitServiceMock() {
  const actual = jest.requireActual<
    typeof import('@/services/units/CanonicalUnitService')
  >('@/services/units/CanonicalUnitService');
  // Resolved on first use: the Node service imports this module itself.
  const node = () =>
    jest
      .requireActual<
        typeof import('@/services/units/NodeCanonicalUnitService')
      >('@/services/units/NodeCanonicalUnitService')
      .getNodeCanonicalUnitService();
  return {
    ...actual,
    getCanonicalUnitService: () => ({
      getById: async (id: string, options: { family: 'battlemechs' }) =>
        node().getByIdSync(id, options) ?? null,
      hasFamily: async () => true,
      invalidateUnit: () => undefined,
    }),
  };
}

/** A new `fetch` spy that answers with the file under `public/`. */
export function publicFileFetch() {
  return jest.fn().mockImplementation(async (url: string) => {
    const bytes = readFileSync(join('public', url.split('?')[0]));
    return { ok: true, arrayBuffer: async () => new Uint8Array(bytes).buffer };
  });
}
