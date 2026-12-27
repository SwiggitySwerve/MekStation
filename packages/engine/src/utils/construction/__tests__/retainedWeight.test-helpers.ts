import type { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import type { UnitState } from '@/unit-editor/unitState';

import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

/** The unit saved under `id` and loaded back as a custom design. */
export function reopenSaved(
  loader: UnitLoaderService,
  unit: UnitState,
  id: string,
): UnitState {
  const saved = serializeCustomUnitState(unit, {
    id,
    chassis: unit.chassis,
    variant: unit.model,
    era: Era.DARK_AGE,
  });
  return loader.mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(saved))),
    false,
  );
}
