import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  computeProtoMechBVFromState,
  createDefaultProtoMechState,
} from '@/unit-editor/protoMechState';
import { computeProtoEngineRating } from '@/utils/construction/protomech/index';

describe('Pinned ProtoMek engine rating', () => {
  function makeStore(tonnage = 5, chassisType = ProtoChassis.BIPED) {
    return createProtoMechStore(
      createDefaultProtoMechState({ tonnage, chassisType }),
    );
  }

  it('updates rating and movement aliases after each relevant edit', () => {
    const store = makeStore();
    store.getState().setWalkMP(6);
    expect(store.getState()).toMatchObject({
      engineRating: 45,
      walkMP: 6,
      cruiseMP: 6,
    });
    store.getState().setChassisType(ProtoChassis.QUAD);
    expect(store.getState().engineRating).toBe(35);
    store.getState().setChassisType(ProtoChassis.GLIDER);
    expect(store.getState().engineRating).toBe(35);
    // A tonnage edit keeps the walk and recomputes the engine for it
    // (PMStructureTab.java:446-456); it used to reset walk to 10 minus the tonnage.
    store.getState().setTonnage(7);
    expect(store.getState()).toMatchObject({
      engineRating: computeProtoEngineRating(7, 6, ProtoChassis.GLIDER),
      walkMP: 6,
      cruiseMP: 6,
    });
    store.getState().setCruiseMP(4);
    expect(store.getState()).toMatchObject({
      engineRating: 28,
      walkMP: 4,
      cruiseMP: 4,
    });
    expect(store.getState().bvBreakdown).toEqual(
      computeProtoMechBVFromState(store.getState()),
    );
  });

  it('calculates from the admitted cruise value when the minimum applies', () => {
    const store = makeStore();
    store.getState().setCruiseMP(-1);
    expect(store.getState()).toMatchObject({
      engineRating: 10,
      walkMP: 1,
      cruiseMP: 1,
    });
  });

  it('keeps the booster separate from base movement and engine rating', () => {
    const store = makeStore();
    store.getState().setWalkMP(6);
    store.getState().setMyomerBooster(true);
    expect(store.getState()).toMatchObject({
      engineRating: 45,
      walkMP: 6,
      cruiseMP: 6,
    });
  });

  it('inverts a representable rating and synchronizes both movement fields', () => {
    const store = makeStore();
    store.getState().setEngineRating(45);
    expect(store.getState()).toMatchObject({
      engineRating: 45,
      walkMP: 6,
      cruiseMP: 6,
    });
    expect(store.getState().bvBreakdown).toEqual(
      computeProtoMechBVFromState(store.getState()),
    );
  });

  it('preserves an existing speed when rounding makes the inverse ambiguous', () => {
    const store = makeStore(2);
    store.getState().setCruiseMP(17);
    store.getState().setEngineRating(55);
    expect(store.getState()).toMatchObject({
      engineRating: 55,
      walkMP: 17,
      cruiseMP: 17,
    });
  });

  it('otherwise selects the greatest integer speed with exactly that rating', () => {
    const store = makeStore(2);
    store.getState().setEngineRating(55);
    expect(store.getState()).toMatchObject({
      engineRating: 55,
      walkMP: 18,
      cruiseMP: 18,
    });
  });

  it.each([31, 35, 30.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejects rating %s before mutating the store',
    (rating) => {
      const store = makeStore();
      const before = store.getState();
      expect(() => store.getState().setEngineRating(rating)).toThrow(/rating/i);
      expect(store.getState()).toBe(before);
    },
  );
});
