import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { Era } from '@/types/temporal/Era';
import { type UnitState } from '@/unit-editor/unitState';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

export const load = (file: unknown) =>
  new UnitLoaderService().mapToUnitState(parseUnit(file), false);

export const save = (state: UnitState) =>
  JSON.parse(
    JSON.stringify(
      serializeCustomUnitState(state, {
        id: 'custom-quirks',
        chassis: state.chassis,
        variant: 'Quirked',
        era: Era.STAR_LEAGUE,
      }),
    ),
  ) as Record<string, unknown> & { quirks?: string[] };
