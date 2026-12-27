/**
 * Save and cold-reopen fixtures shared by the engine and store cases of the
 * Small Craft empty-transporter tests.
 */

import fs from 'node:fs';
import path from 'node:path';

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import {
  getSaveEra,
  serializeCustomAerospaceState,
} from '@/utils/serialization/CustomUnitSerializer';

export async function loadCanonicalDefinition(
  fileName: string,
  unitId: string,
): Promise<AerospaceDefinition> {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;
  const loaded = await loadUnitDefinition(
    { read: async () => raw },
    { source: 'canonical', id: unitId, family: 'aerospace' },
  );
  if (
    !loaded.success ||
    !isDefinitionForFamily('aerospace', loaded.definition)
  ) {
    throw new Error(`Failed canonical aerospace load for ${fileName}`);
  }
  return loaded.definition;
}

export async function loadCanonicalState(
  fileName: string,
  unitId: string,
): Promise<AerospaceState> {
  return mapAerospaceDefinitionToState(
    await loadCanonicalDefinition(fileName, unitId),
    { id: `mapped-${unitId}`, createdAt: 1700000000000 },
  );
}

export async function saveAndColdReopen(
  state: AerospaceState,
  customId: string,
  { label = customId, reopenedId = `reopened-${customId}` } = {},
): Promise<{
  readonly savedJson: Record<string, unknown>;
  readonly reopened: AerospaceState;
}> {
  const saved = serializeCustomAerospaceState(state, {
    id: customId,
    chassis: state.chassis,
    variant: state.model,
    era: getSaveEra(state.year, undefined),
  });
  const savedJson = JSON.parse(JSON.stringify(saved)) as Record<
    string,
    unknown
  >;
  const loaded = await loadUnitDefinition(
    { read: async () => savedJson },
    { source: 'custom', id: customId, family: 'aerospace' },
  );
  if (
    !loaded.success ||
    !isDefinitionForFamily('aerospace', loaded.definition)
  ) {
    throw new Error(`Failed custom aerospace cold reopen for ${label}`);
  }
  const reopened = mapAerospaceDefinitionToState(loaded.definition, {
    id: reopenedId,
    createdAt: 1700000000000,
  });
  return { savedJson, reopened };
}
