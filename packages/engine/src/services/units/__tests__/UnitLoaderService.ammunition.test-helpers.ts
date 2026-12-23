import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { unitLoaderService } from '@/services/units/unitLoaderService';

import { parseUnit } from '../unitLoaderService/unitContractAdapter';

export const loadDefinition = (
  file = '3-succession-wars/standard/Atlas AS7-D (Danielle).json',
) =>
  parseUnit(
    JSON.parse(
      readFileSync(
        join(process.cwd(), `public/data/units/battlemechs/${file}`),
        'utf8',
      ),
    ),
  );

/** Serves the committed unit catalog to the loader in place of the browser. */
export function serveCatalogFromDisk() {
  global.fetch = jest.fn(async (input: string) => {
    const file = join(
      'public',
      decodeURIComponent(new URL(input, 'http://localhost').pathname),
    );
    return {
      ok: true,
      json: async () => JSON.parse(readFileSync(file, 'utf8')),
    };
  }) as jest.Mock;
  resetCanonicalUnitService();
}

/** Loads a committed BattleMech into editor state, failing the test if it cannot. */
export async function load(id: string) {
  const loaded = await unitLoaderService.loadUnit(
    id,
    'canonical',
    'battlemechs',
  );
  if (!loaded.success || !loaded.state) throw new Error(loaded.error);
  return loaded.state;
}
