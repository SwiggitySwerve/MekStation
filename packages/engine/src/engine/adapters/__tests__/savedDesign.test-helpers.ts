import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

/** A unit document as the editor loads it. */
export function load(document: unknown, fromCatalog: boolean) {
  return new UnitLoaderService().mapToUnitState(
    parseUnit(document as Parameters<typeof parseUnit>[0]),
    fromCatalog,
  );
}

/** The library document of an editor state, saved as 'custom-copy'. */
export function save(state: ReturnType<typeof load>) {
  return JSON.parse(
    JSON.stringify(
      serializeCustomUnitState(state, {
        id: 'custom-copy',
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      }),
    ),
  );
}
