/** The technology campaign units are built with, read from each design. */
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { parseUnitReference } from '@/types/unit/UnitIndex';

type UnitDesignReference = Pick<
  IRosterUnitProjection,
  'unitId' | 'unitRef' | 'unitSource' | 'sourceVersion'
>;

/** The `techBase` one unit's design states; undefined when it cannot be read. */
async function statedTechBase(
  unit: UnitDesignReference,
): Promise<string | undefined> {
  if (!unit.unitRef) return undefined;
  try {
    const { id, family } = parseUnitReference(unit.unitRef);
    let design: unknown;
    if (unit.unitSource !== 'custom')
      design = await getCanonicalUnitService().getById(id, {
        family: family ?? 'battlemechs',
      });
    else if (isSavedDesignVersion(unit.sourceVersion))
      design = (await customUnitApiService.getVersion(id, unit.sourceVersion))
        ?.data;
    else design = await customUnitApiService.getById(id);
    const techBase = (design as { techBase?: unknown } | null | undefined)
      ?.techBase;
    return typeof techBase === 'string' ? techBase : undefined;
  } catch {
    return undefined;
  }
}

/** By unit id; a unit whose design cannot be read is left out. */
export async function readUnitTechBases(
  units: readonly UnitDesignReference[],
): Promise<ReadonlyMap<string, string>> {
  const read = await Promise.all(
    units.map(
      async (unit) => [unit.unitId, await statedTechBase(unit)] as const,
    ),
  );
  return new Map(
    read.flatMap(([unitId, techBase]) =>
      techBase ? [[unitId, techBase] as const] : [],
    ),
  );
}
