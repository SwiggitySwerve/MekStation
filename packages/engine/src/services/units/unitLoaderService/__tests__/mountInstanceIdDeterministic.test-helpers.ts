import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

export function load(unit: unknown) {
  return new UnitLoaderService().mapToUnitState(
    parseUnit(unit as Parameters<typeof parseUnit>[0]),
    true,
  );
}

/** The unit as its saved JSON document. */
export const save = (state: ReturnType<typeof load>) =>
  JSON.parse(
    JSON.stringify(
      serializeCustomUnitState(state, {
        id: state.id,
        chassis: state.chassis,
        variant: state.model,
        era: Era.LATE_SUCCESSION_WARS,
      }),
    ),
  );
