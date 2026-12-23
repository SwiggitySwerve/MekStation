/**
 * Catalog load and save/reopen fixtures shared by the engine and store cases of
 * the Small Craft zero-quarters tests.
 */

import fs from 'node:fs';
import path from 'node:path';

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import {
  getSaveEra,
  serializeCustomAerospaceState,
} from '@/utils/serialization/CustomUnitSerializer';

export async function loadMapAndRoundTripCatalogAerospace(
  fileName: string,
  unitId: string,
): Promise<{
  mapped: AerospaceState;
  reopened: AerospaceState;
  savedJson: Record<string, unknown>;
}> {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;

  const canonical = await loadUnitDefinition(
    { read: async () => raw },
    { source: 'canonical', id: unitId, family: 'aerospace' },
  );
  if (
    !canonical.success ||
    !isDefinitionForFamily('aerospace', canonical.definition)
  ) {
    throw new Error(`Failed canonical aerospace load for ${fileName}`);
  }

  const mapped = mapAerospaceDefinitionToState(canonical.definition, {
    id: `mapped-${unitId}`,
    createdAt: 1700000000000,
  });

  const saved = serializeCustomAerospaceState(mapped, {
    id: `custom-${unitId}`,
    chassis: mapped.chassis,
    variant: mapped.model,
    era: getSaveEra(mapped.year, undefined),
  });
  const savedJson = JSON.parse(JSON.stringify(saved)) as Record<
    string,
    unknown
  >;

  const reopenedLoad = await loadUnitDefinition(
    { read: async () => savedJson },
    { source: 'custom', id: `custom-${unitId}`, family: 'aerospace' },
  );
  if (
    !reopenedLoad.success ||
    !isDefinitionForFamily('aerospace', reopenedLoad.definition)
  ) {
    throw new Error(`Failed custom aerospace reopen for ${fileName}`);
  }

  const reopened = mapAerospaceDefinitionToState(reopenedLoad.definition, {
    id: `reopened-${unitId}`,
    createdAt: 1700000000000,
  });

  return { mapped, reopened, savedJson };
}
