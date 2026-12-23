import type { IUnitContract } from '@/types/contracts';
import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitRepository } from '@/services/units/UnitRepository';
import { Era } from '@/types/temporal/Era';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

async function persistAndLoadCustomAerospace(
  definition: IUnitContract,
  repository: UnitRepository,
  getByIdMock: jest.Mock,
  variantOverride?: string,
): Promise<{ readonly savedId: string; readonly state: AerospaceState }> {
  const variant =
    variantOverride ?? definition.model ?? definition.variant ?? 'custom';
  if (!definition.chassis) throw new Error('Aerospace fixture has no chassis');
  const created = repository.create({
    chassis: definition.chassis,
    variant,
    data: { ...definition, model: variant, variant },
  });
  if (!created.success) {
    throw new Error(`UnitRepository.create failed: ${created.error.message}`);
  }
  const stored = repository.getById(created.data.id);
  if (!stored) {
    throw new Error(`UnitRepository.getById missing ${created.data.id}`);
  }
  getByIdMock.mockResolvedValueOnce(JSON.parse(stored.data));
  const loaded = await new UnitLoaderService().loadCustomUnit(
    created.data.id,
    'aerospace',
  );
  if (!loaded.success || loaded.familyState?.store !== 'aerospace') {
    throw new Error(
      `UnitLoaderService.loadCustomUnit failed: ${JSON.stringify(loaded)}`,
    );
  }
  return { savedId: created.data.id, state: loaded.familyState.state };
}

export async function importBlkAndLoadThroughPublicLoader(
  blkText: string,
  repository: UnitRepository,
  getByIdMock: jest.Mock,
  variantTag: string,
) {
  const imported = await importBLKDefinition(blkText);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? 'no detail'})`,
    );
  }
  if (!isDefinitionForFamily('aerospace', imported.data.definition)) {
    throw new Error(
      `Expected aerospace definition, got ${imported.data.definition.unitType}`,
    );
  }
  const { savedId, state } = await persistAndLoadCustomAerospace(
    imported.data.definition,
    repository,
    getByIdMock,
    variantTag,
  );
  return { definition: imported.data.definition, savedId, state };
}

export async function serializePersistAndReopenAerospace(
  state: AerospaceState,
  repository: UnitRepository,
  getByIdMock: jest.Mock,
  id: string,
  variantTag: string,
) {
  const saved = serializeCustomAerospaceState(state, {
    id,
    chassis: state.chassis,
    variant: variantTag,
    era: Era.DARK_AGE,
  });
  const { savedId, state: reopened } = await persistAndLoadCustomAerospace(
    saved,
    repository,
    getByIdMock,
    variantTag,
  );
  return { saved, savedId, reopened };
}
