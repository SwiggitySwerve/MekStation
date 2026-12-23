import {
  id,
  load,
} from '@/services/units/handlers/__tests__/ProtoMechEquipmentSource.test-helpers';
import { ProtoMechUnitHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import {
  clearAllProtoMechStores,
  hydrateOrCreateProtoMech,
} from '@/stores/protoMechStoreRegistry';
import { createProtoMechStore } from '@/stores/useProtoMechStore';
import {
  createDefaultProtoMechState,
  computeProtoMechBVFromState,
} from '@/unit-editor/protoMechState';
import * as protoBV from '@/utils/construction/protomech/protoMechBV';

jest.mock('@/utils/construction/protomech/protoMechBV', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/protomech/protoMechBV')
  >('@/utils/construction/protomech/protoMechBV');
  return {
    ...actual,
    calculateProtoMechBV: jest.fn(actual.calculateProtoMechBV),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  clearAllProtoMechStores();
  localStorage.clear();
});
afterEach(() => {
  clearAllProtoMechStores();
  jest.restoreAllMocks();
});

describe('ProtoMek equipment source data flow', () => {
  it('carries metadata through the actual store projection and saved-state loader', () => {
    const unit = load({
      'Torso Equipment': 'CLSRM2 Ammo (7)\nCommsGear:SIZE:1.25',
    });
    const state = {
      ...createDefaultProtoMechState({ id, tonnage: 5 }),
      equipment: [...unit.equipment],
    };
    const spy = jest.mocked(protoBV.calculateProtoMechBV);
    computeProtoMechBVFromState(state);
    expect(
      spy.mock.calls.at(-1)?.[0].equipment.map((mount) => mount.blkSource),
    ).toEqual(unit.equipment.map((mount) => mount.blkSource));
    const store = createProtoMechStore(state);
    store.getState().setName('Saved source syntax');
    const saved = localStorage.getItem(`megamek-protomech-${id}`);
    expect(saved).toContain('blkSource');
    const hydrated = hydrateOrCreateProtoMech(id, { tonnage: 5 });
    expect(hydrated.getState().equipment).toEqual(unit.equipment);
    expect(localStorage.getItem(`megamek-protomech-${id}`)).toBe(saved);
    hydrated.getState().setJumpMP(2);
    expect(hydrated.getState().equipment).toEqual([
      ...unit.equipment,
      expect.objectContaining({
        equipmentId: 'ProtoMechJumpJet',
        sourceRow: null,
      }),
    ]);
  });
});
