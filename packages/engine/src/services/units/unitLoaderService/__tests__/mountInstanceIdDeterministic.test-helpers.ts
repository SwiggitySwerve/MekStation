import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

export function load(unit: unknown) {
  return new UnitLoaderService().mapToUnitState(
    parseUnit(unit as Parameters<typeof parseUnit>[0]),
    true,
  );
}
