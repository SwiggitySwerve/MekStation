import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoMechLocation as L } from '@/types/construction/UnitLocation';
import { ProtoChassis as C } from '@/types/unit/ProtoMechInterfaces';
import {
  createDefaultProtoMechState,
  computeProtoMechBVFromState,
} from '@/unit-editor/protoMechState';
import { computeProtoArmorLimits } from '@/utils/construction/protomech';
import { locations } from '@/utils/construction/protomech/__tests__/armor.test-helpers';

describe.each(Object.values(C))('%s armor consumers', (chassis) => {
  it.each([2, 5, 9, 9.25, 15])(
    'explicit allocation at %s t respects topology and caps and refreshes BV',
    (tonnage) => {
      for (const gun of [false, true]) {
        const store = createProtoMechStore(
          createDefaultProtoMechState({
            id: 'armor-test',
            tonnage,
            chassisType: chassis,
          }),
        );
        store.getState().setMainGun(gun);
        const limits = computeProtoArmorLimits(tonnage, chassis, gun);
        store.getState().autoAllocateArmor();
        const state = store.getState();
        const points = Object.values(state.armorByLocation);
        expect(points.every((p) => Number.isInteger(p) && p >= 0)).toBe(true);
        expect(points.reduce((a, b) => a + b, 0)).toBe(
          Math.min(
            limits.total,
            Object.values(limits.byLocation).reduce((a, b) => a + b, 0),
          ),
        );
        for (const loc of locations)
          expect(state.armorByLocation[loc]).toBeLessThanOrEqual(
            limits.byLocation[loc],
          );
        expect(state.bvBreakdown).toEqual(computeProtoMechBVFromState(state));
        const allocation = { ...state.armorByLocation };
        store.getState().autoAllocateArmor();
        expect(store.getState().armorByLocation).toEqual(allocation);
      }
    },
  );
});

it('keeps manual armor on unrelated edits and only allocates when requested', () => {
  const initial = createDefaultProtoMechState({
    id: 'preserved-armor',
    tonnage: 5,
  });
  initial.armorByLocation[L.HEAD] = 99;
  initial.structureByLocation[L.TORSO] = 7;
  const store = createProtoMechStore(initial);
  const before = { ...store.getState().armorByLocation };
  store.getState().setCruiseMP(6);
  expect(store.getState().armorByLocation).toEqual(before);
  store.getState().autoAllocateArmor();
  expect(store.getState().armorByLocation[L.TORSO]).toBeLessThanOrEqual(14);
  expect(store.getState().armorByLocation[L.HEAD]).toBeLessThanOrEqual(4);
});
