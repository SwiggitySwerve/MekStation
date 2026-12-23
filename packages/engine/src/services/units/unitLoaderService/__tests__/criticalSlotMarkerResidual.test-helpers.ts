import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { getCriticalSlotsForLocation } from '../criticalSlotEquipment';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

export const loader = new UnitLoaderService();
export const read = (file: string) =>
  parseUnit(
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
        'utf8',
      ),
    ),
  );
export const markerCellsOf = (
  source: ReturnType<typeof read>,
  token: string,
): IUnrecoveredCriticalSlot[] =>
  Object.values(MechLocation).flatMap((location) =>
    (getCriticalSlotsForLocation(source.criticalSlots, location) ?? []).flatMap(
      (text, slot) => (text === token ? [{ text, location, slot }] : []),
    ),
  );
export const save = (state: UnitState) =>
  serializeCustomUnitState(state, {
    id: 'marker-evidence',
    chassis: state.chassis,
    variant: state.model,
    era: Era.LATE_SUCCESSION_WARS,
  });
export const savedCell = (
  saved: ReturnType<typeof save>,
  { location, slot }: IUnrecoveredCriticalSlot,
) => getCriticalSlotsForLocation(saved.criticalSlots, location)?.[slot] ?? null;
