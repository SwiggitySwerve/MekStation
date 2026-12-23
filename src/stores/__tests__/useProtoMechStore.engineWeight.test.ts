import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  createDefaultProtoMechState,
  computeProtoMechBVFromState,
} from '@/unit-editor/protoMechState';
import { calculateProtoMechBV } from '@/utils/construction/protomech/protoMechBV';

jest.mock('@/utils/construction/protomech/protoMechBV', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/protomech/protoMechBV')
  >('@/utils/construction/protomech/protoMechBV');
  return {
    ...actual,
    calculateProtoMechBV: jest.fn(actual.calculateProtoMechBV),
  };
});

describe('Pinned ProtoMech normal engine mass', () => {
  it('uses current store ratings without persisting derived mass or disrupting edits', () => {
    const initial = createDefaultProtoMechState({
      id: 'mass-store',
      tonnage: 5,
    });
    const store = createProtoMechStore(initial);
    store.getState().setCruiseMP(6);
    computeProtoMechBVFromState(store.getState());
    expect(jest.mocked(calculateProtoMechBV).mock.lastCall?.[0]).toMatchObject({
      engineRating: 45,
      engineWeight: 1,
    });
    expect(store.getState()).not.toHaveProperty('engineWeight');
    const invalid = createProtoMechStore({
      ...initial,
      engineRating: -4,
      chassisType: ProtoChassis.QUAD,
      tonnage: 2,
      walkMP: 0,
      cruiseMP: 0,
    });
    expect(
      jest.mocked(calculateProtoMechBV).mock.lastCall?.[0].engineWeight,
    ).toBeNull();
    expect(() => invalid.getState().setName('Retained design')).not.toThrow();
    expect(invalid.getState().engineRating).toBe(-4);
  });
});
