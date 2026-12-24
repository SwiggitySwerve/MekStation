/** Changing heat sinks or jump jets keeps the ones that stay mounted. */
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { JumpJetType } from '@/utils/construction/movementCalculations';

import {
  createHeatSinkEquipmentList,
  resizeHeatSinkEquipment,
} from '../heatSinkEquipmentUtils';
import {
  createJumpJetEquipmentList,
  resizeJumpJetEquipment,
} from '../jumpJetUtils';

const laser = {
  ...createHeatSinkEquipmentList(HeatSinkType.SINGLE, 1)[0]!,
  instanceId: 'laser',
  equipmentId: 'medium-laser',
} as IMountedEquipmentInstance;

const placed = (count: number, type = HeatSinkType.SINGLE) =>
  createHeatSinkEquipmentList(type, count).map((sink, slot) => ({
    ...sink,
    location: MechLocation.LEFT_TORSO,
    slots: [slot],
  }));

it('leaves every sink placed when the number goes up and back', () => {
  const [first, ...rest] = placed(4);
  const before = [first!, laser, ...rest];
  const more = resizeHeatSinkEquipment(before, HeatSinkType.SINGLE, 6);
  expect(more.slice(0, 5)).toEqual(before);
  expect(more.slice(5).map(({ location }) => location)).toEqual([
    undefined,
    undefined,
  ]);
  expect(resizeHeatSinkEquipment(more, HeatSinkType.SINGLE, 4)).toEqual(before);
});

it('removes the sinks without a place first, then the last one placed', () => {
  const [loose] = createHeatSinkEquipmentList(HeatSinkType.SINGLE, 1);
  const mounted = placed(3);
  const before = [loose!, ...mounted];
  expect(resizeHeatSinkEquipment(before, HeatSinkType.SINGLE, 3)).toEqual(
    mounted,
  );
  expect(resizeHeatSinkEquipment(before, HeatSinkType.SINGLE, 2)).toEqual(
    mounted.slice(0, 2),
  );
  expect(
    resizeHeatSinkEquipment([...before, laser], HeatSinkType.SINGLE, 0),
  ).toEqual([laser]);
});

it('removes pod-mounted sinks of an Omni before the fixed ones', () => {
  const [pod, fixed] = placed(2);
  const before = [{ ...pod!, isOmniPodMounted: true }, fixed!];
  expect(resizeHeatSinkEquipment(before, HeatSinkType.SINGLE, 1)).toEqual([
    fixed,
  ]);
});

it('fits new sinks without a place when the type changes', () => {
  const after = resizeHeatSinkEquipment(
    [laser, ...placed(2)],
    HeatSinkType.DOUBLE_IS,
    2,
  );
  expect(after.map(({ equipmentId }) => equipmentId)).toEqual([
    'medium-laser',
    'double-heat-sink',
    'double-heat-sink',
  ]);
  expect(after.slice(1).every(({ location }) => !location)).toBe(true);
});

it('leaves the jump jets placed the same way', () => {
  const jets = createJumpJetEquipmentList(50, 3, JumpJetType.STANDARD).map(
    (jet, slot) => ({
      ...jet,
      location: MechLocation.LEFT_TORSO,
      slots: [slot],
    }),
  );
  const resize = (equipment: IMountedEquipmentInstance[], jumpMP: number) =>
    resizeJumpJetEquipment(equipment, 50, jumpMP, JumpJetType.STANDARD);
  const more = resize([laser, ...jets], 5);
  expect(more.slice(0, 4)).toEqual([laser, ...jets]);
  expect(more).toHaveLength(6);
  expect(resize(more, 3)).toEqual([laser, ...jets]);
});
