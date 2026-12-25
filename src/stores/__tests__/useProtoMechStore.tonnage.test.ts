/**
 * ProtoMech motive changes.
 *
 * MegaMekLab 62bf193 has one tonnage spinner, 2 to 15 t, for every motive
 * (PMChassisView.java:79), so a motive change does not move the tonnage, and ultraheavy
 * is a mass above 9 t (PMChassisView.java:205-207). The range, the kept walk and the
 * refusal are tested on the pinned corpus in useProtoMechStore.ultraheavyMass.test.ts.
 */

import { createNewProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { computeProtoStructure } from '@/utils/construction/protomech';

describe('ProtoMech store setChassisType', () => {
  it('keeps a 5 t ProtoMech at 5 t when it becomes a Quad', () => {
    const store = createNewProtoMechStore({ tonnage: 5 });

    store.getState().setChassisType(ProtoChassis.QUAD);

    const state = store.getState();
    expect(state.tonnage).toBe(5);
    expect(state.structureByLocation).toEqual(
      computeProtoStructure(5, ProtoChassis.QUAD, state.hasMainGun),
    );
  });

  it('keeps a Glider above the Light class without a finding (no pinned weight rule)', () => {
    const store = createNewProtoMechStore({ tonnage: 9 });

    store.getState().setChassisType(ProtoChassis.GLIDER);

    const state = store.getState();
    expect(state.tonnage).toBe(9);
  });
});
