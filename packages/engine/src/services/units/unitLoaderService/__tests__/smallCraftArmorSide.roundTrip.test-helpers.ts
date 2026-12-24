import fixtures from '@/services/units/handlers/__tests__/fixtures/source-load-legality.json';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { UnitContract } from '@/types/contracts';
import { getEraForYear } from '@/types/temporal/Era';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

import type { mapAerospaceDefinitionToState } from '../aerospaceDefinitionMapper';

import { isDefinitionForFamily } from '../definitionTypes';

export const rawBus = fixtures.nativeValidity.rows.find((r) =>
  r.path.endsWith('/Bus S-7AC.blk'),
)!.content;
export function typed(data: unknown) {
  const def = UnitContract.parse(data);
  if (!isDefinitionForFamily('aerospace', def))
    throw Error('Expected aerospace');
  return def;
}
export async function readBus(text = rawBus) {
  const loaded = await importBLKDefinition(text);
  if (!loaded.success) throw Error(JSON.stringify(loaded.error));
  return typed(loaded.data.definition);
}
export function save(state: ReturnType<typeof mapAerospaceDefinitionToState>) {
  const saved = serializeCustomAerospaceState(state, {
    id: 'custom-bus',
    chassis: state.chassis,
    variant: state.model,
    era: getEraForYear(state.year),
  });
  return typed(JSON.parse(JSON.stringify(saved)));
}
