import { MechLocation } from '@/types/construction';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { Era } from '@/types/temporal/Era';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { loadedWarhammer } from './armActuatorTopology.test-helpers';

beforeEach(() => localStorage.clear());

it('still rejects a heat sink overlapping an installed hand actuator', () => {
  const state = loadedWarhammer();
  expect(
    getEquipmentSlotIssues(
      state.equipment,
      state.configuration,
      state.engineType,
      state.engineRating,
      state.gyroType,
    ),
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        message: expect.stringContaining('overlaps a fixed system'),
      }),
    ]),
  );
});

it('does not create arm critical grids for a non-arm configuration', () => {
  const saved = serializeCustomUnitState(
    {
      ...loadedWarhammer(),
      configuration: MechConfiguration.QUAD,
      equipment: [],
    },
    {
      id: 'custom-quad',
      chassis: 'Quad',
      variant: 'Test',
      era: Era.AGE_OF_WAR,
    },
  );
  expect(saved.criticalSlots?.[MechLocation.LEFT_ARM]).toBeUndefined();
  expect(saved.criticalSlots?.[MechLocation.RIGHT_ARM]).toBeUndefined();
});
