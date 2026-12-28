// Shared by the construction weight tests: the equipment file reader that stands in for fetch, and the
// lookup of a pinned source row by file name.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The mock of EquipmentFileReader: the equipment catalog read from public/ on disk. */
export const diskEquipmentReader = {
  readJsonFile: async (file: string): Promise<unknown> =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
};

export const fixture = <T extends { path: string }>(
  rows: readonly T[],
  name: string,
): T => rows.find((row) => row.path.endsWith(name)) as T;
