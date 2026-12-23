import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  createDefaultProtoMechState,
  computeProtoMechBVFromState,
} from '@/unit-editor/protoMechState';
import { computeProtoEngineRating } from '@/utils/construction/protomech/index';

describe('Pinned undamaged ProtoMech running movement', () => {
  it.each([false, true])(
    'refreshes all six movement actions with booster=%s',
    (booster) => {
      const store = createProtoMechStore({
        ...createDefaultProtoMechState({ tonnage: 2 }),
        hasMyomerBooster: booster,
      });
      const check = (walk: number, run: number) => {
        expect(store.getState()).toMatchObject({
          walkMP: walk,
          cruiseMP: walk,
          flankMP: run,
        });
        expect(store.getState().bvBreakdown).toEqual(
          computeProtoMechBVFromState(store.getState()),
        );
      };
      store.getState().setCruiseMP(5);
      check(5, booster ? 10 : 8);
      store.getState().setWalkMP(3);
      check(3, booster ? 6 : 5);
      store.getState().setEngineRating(16);
      check(5, booster ? 10 : 8);
      expect(store.getState().engineRating).toBe(16);
      store.getState().setChassisType(ProtoChassis.QUAD);
      check(5, booster ? 10 : 8);
      expect(store.getState().engineRating).toBe(12);
      // A tonnage edit keeps the walk and recomputes the engine for it
      // (PMStructureTab.java:446-456); it used to reset walk to 10 minus the tonnage.
      store.getState().setTonnage(7);
      check(5, booster ? 10 : 8);
      const quad7 = computeProtoEngineRating(7, 5, ProtoChassis.QUAD);
      expect(store.getState().engineRating).toBe(quad7);
      store.getState().setMyomerBooster(!booster);
      check(5, booster ? 8 : 10);
      expect(store.getState().engineRating).toBe(quad7);
    },
  );

  it('retains existing clamps and the direct-rating zero-speed case', () => {
    const store = createProtoMechStore(
      createDefaultProtoMechState({ tonnage: 2 }),
    );
    store.getState().setCruiseMP(0);
    expect(store.getState()).toMatchObject({ walkMP: 1, flankMP: 2 });
    // MML bounds walk only by the engine (rating <= 500): a 2 t biped's fastest walk is
    // 166, whose rating is 498; walk 167 would need 502 (PMStructureTab.java:264-276).
    store.getState().setWalkMP(999);
    expect(store.getState()).toMatchObject({ walkMP: 166, flankMP: 249 });
    store.getState().setEngineRating(0);
    expect(store.getState()).toMatchObject({
      walkMP: 0,
      cruiseMP: 0,
      flankMP: 0,
    });
  });

  it('preserves saved flank through unrelated edits until a movement edit', () => {
    const store = createProtoMechStore({
      ...createDefaultProtoMechState({ tonnage: 2 }),
      walkMP: 5,
      cruiseMP: 5,
      flankMP: 6,
    });
    store.getState().setName('Saved movement');
    expect(store.getState().flankMP).toBe(6);
    store.getState().setWalkMP(5);
    expect(store.getState().flankMP).toBe(8);
  });
});
