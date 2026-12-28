import {
  handler,
  load,
} from '@/services/units/handlers/__tests__/ProtoMechEquipmentSource.test-helpers';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  createDefaultProtoMechState,
  computeProtoMechBVFromState,
} from '@/unit-editor/protoMechState';

import { computeRunMP } from '../index';
import { calculateProtoMechBV } from '../protoMechBV';

jest.mock('@/utils/construction/protomech/protoMechBV', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/protomech/protoMechBV')
  >('@/utils/construction/protomech/protoMechBV');
  return {
    ...actual,
    calculateProtoMechBV: jest.fn(actual.calculateProtoMechBV),
  };
});

describe('Pinned undamaged ProtoMech running movement', () => {
  // Actual ProtoMek.getRunMP observations at MegaMek48fcb2f6.
  it.each([
    [0, 0, 0],
    [1, 2, 2],
    [2, 3, 4],
    [3, 5, 6],
    [4, 6, 8],
    [5, 8, 10],
    [6, 9, 12],
    [8, 12, 16],
  ])('walk %s has ordinary run %s and boosted run %s', (walk, run, boosted) => {
    expect(computeRunMP(walk, false)).toBe(run);
    expect(computeRunMP(walk, true)).toBe(boosted);
    expect(computeRunMP(walk)).toBe(run);
  });

  // The default walk is the motive's minimum (biped 1, quad 2, glider 3): MML's new unit
  // starts at walk 1 (PMMainUI.java:140-147) and a motive change raises walk to the
  // minimum (MovementView.java:289). Run is ceil(1.5 x walk).
  it.each([
    [2, ProtoChassis.BIPED, 1, 2],
    [2, ProtoChassis.QUAD, 2, 3],
    [2, ProtoChassis.GLIDER, 3, 5],
    [15, ProtoChassis.ULTRAHEAVY, 1, 2],
  ] satisfies [number, ProtoChassis, number, number][])(
    'creates %s-ton %s movement at its minimum walk, as MML starts a new unit',
    (tonnage, chassisType, walk, run) => {
      expect(
        createDefaultProtoMechState({ tonnage, chassisType }),
      ).toMatchObject({
        walkMP: walk,
        cruiseMP: walk,
        flankMP: run,
      });
    },
  );

  it.each([false, true])(
    'derives missing saved flank from explicit booster=%s',
    (booster) => {
      const state = {
        ...createDefaultProtoMechState({ tonnage: 2 }),
        walkMP: 5,
        cruiseMP: 5,
        hasMyomerBooster: booster,
      };
      Reflect.deleteProperty(state, 'flankMP');
      computeProtoMechBVFromState(state);
      expect(
        jest.mocked(calculateProtoMechBV).mock.lastCall?.[0],
      ).toMatchObject({
        walkMP: 5,
        runMP: booster ? 10 : 8,
      });
    },
  );

  it.each([false, true])(
    'projects a real raw source with explicit booster=%s',
    (booster) => {
      const unit = load({
        Name: 'Run probe',
        type: 'Clan Level 2',
        tonnage: '2',
        cruiseMP: '5',
        armor: '0\n0\n0\n0\n0',
        'Torso Equipment': booster ? 'CLMyomerBooster' : '',
      });
      expect(unit).toMatchObject({
        cruiseMP: 5,
        engineRating: 16,
        hasMyomerBooster: booster,
      });
      const before = JSON.stringify(unit);
      handler.calculateBV(unit);
      expect(
        jest.mocked(calculateProtoMechBV).mock.lastCall?.[0],
      ).toMatchObject({
        walkMP: 5,
        runMP: booster ? 10 : 8,
        engineRating: 16,
      });
      expect(JSON.stringify(unit)).toBe(before);
    },
  );
});
