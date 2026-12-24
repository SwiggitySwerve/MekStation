import { buildLocationSlots } from '@/components/customizer/tabs/CriticalSlotsTab.slotBuilders';
import { buildPreviewUnitConfig } from '@/components/customizer/tabs/PreviewTab.builders';
import { extractCriticals } from '@/services/printing/recordsheet/dataExtractors';
import { loadedWarhammer } from '@/services/units/unitLoaderService/__tests__/armActuatorTopology.test-helpers';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore } from '@/stores/unit/useUnitStore';
import { MechLocation } from '@/types/construction';
import { Era } from '@/types/temporal/Era';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import warhammer from '../../../public/data/units/battlemechs/1-age-of-war/standard/Warhammer WHM-6R.json';

beforeEach(() => localStorage.clear());

it('loads the canonical Warhammer arm heat sinks without inventing hand actuators', () => {
  expect(warhammer.criticalSlots.LEFT_ARM[3]).toBe('Heat Sink');
  expect(warhammer.criticalSlots.RIGHT_ARM[3]).toBe('Heat Sink');
  const state = loadedWarhammer();
  expect(
    getEquipmentSlotIssues(
      state.equipment,
      state.configuration,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.armActuators,
    ),
  ).toEqual([]);
  for (const location of [MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM]) {
    expect(
      buildLocationSlots(
        location,
        state.engineType,
        state.engineRating,
        state.gyroType,
        state.equipment,
        state.armActuators,
      )[3],
    ).toMatchObject({ type: 'equipment', name: 'Single Heat Sink' });
  }
});

it('keeps omitted hands and exact heat-sink slots through library serialization and browser draft reload', () => {
  const state = loadedWarhammer();
  const saved = serializeCustomUnitState(state, {
    id: 'custom-warhammer-actuators',
    chassis: 'Warhammer',
    variant: 'Regression',
    era: Era.AGE_OF_WAR,
  });
  const loaded = new UnitLoaderService().mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(saved))),
    false,
  );
  expect(loaded.armActuators).toEqual(state.armActuators);
  expect(
    loaded.equipment.map(({ equipmentId, location, slots }) => ({
      equipmentId,
      location,
      slots,
    })),
  ).toEqual(
    state.equipment.map(({ equipmentId, location, slots }) => ({
      equipmentId,
      location,
      slots,
    })),
  );
  expect(saved.criticalSlots?.[MechLocation.LEFT_ARM]?.[3]).toBe(
    'Single Heat Sink',
  );
  expect(
    getEquipmentSlotIssues(
      loaded.equipment,
      loaded.configuration,
      loaded.engineType,
      loaded.engineRating,
      loaded.gyroType,
      loaded.armActuators,
    ),
  ).toEqual([]);
  const store = createUnitStore(state);
  store.setState({ name: 'Browser persisted Warhammer' });
  const persisted = JSON.parse(
    localStorage.getItem(`megamek-unit-${state.id}`) ?? '{}',
  );
  expect(persisted.state.armActuators).toEqual(state.armActuators);
});

it('extracts the final record-sheet table from the saved and reloaded missing-hand design', () => {
  const state = loadedWarhammer();
  const saved = serializeCustomUnitState(state, {
    id: 'custom-print-warhammer',
    chassis: 'Warhammer',
    variant: 'Print',
    era: Era.AGE_OF_WAR,
  });
  const reloaded = new UnitLoaderService().mapToUnitState(
    parseUnit(saved),
    false,
  );
  const config = buildPreviewUnitConfig(reloaded, 4, 6, 1334);
  const rows = extractCriticals(config);
  for (const location of [MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM]) {
    expect(
      rows.find((row) => row.location === location)?.slots[3],
    ).toMatchObject({ content: 'Single Heat Sink', isSystem: false });
  }
  const legacy = extractCriticals({ ...config, criticalSlots: {} });
  expect(
    legacy.find((row) => row.location === MechLocation.LEFT_ARM)?.slots[3],
  ).toMatchObject({ content: 'Hand Actuator', isSystem: true });
});
