import { BlkParserService } from '@/services/conversion/BlkParserService';
import { ProtoMechUnitHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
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
  // minimum (MovementView.java:289). Run is ceil(1.5 x walk). The old expectations (walk
  // 4, or 3 for an ultraheavy) came from a weight-class table MML does not have.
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
      const tags = {
        UnitType: 'ProtoMek',
        Name: 'Run probe',
        Model: 'A',
        year: '3060',
        type: 'Clan Level 2',
        Tonnage: '2',
        motion_type: 'Biped',
        cruiseMP: '5',
        armor: '0\n0\n0\n0\n0',
        'Torso Equipment': booster ? 'CLMyomerBooster' : '',
      };
      const parsed = new BlkParserService().parse(
        Object.entries(tags)
          .map(([key, value]) => `<${key}>\n${value}\n</${key}>`)
          .join('\n'),
      );
      if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
      const handler = new ProtoMechUnitHandler();
      const loaded = handler.parse(parsed.data.document);
      if (!loaded.success) throw new Error(loaded.error.errors.join('; '));
      expect(loaded.data.unit).toMatchObject({
        cruiseMP: 5,
        engineRating: 16,
        hasMyomerBooster: booster,
      });
      const before = JSON.stringify(loaded.data.unit);
      handler.calculateBV(loaded.data.unit);
      expect(
        jest.mocked(calculateProtoMechBV).mock.lastCall?.[0],
      ).toMatchObject({
        walkMP: 5,
        runMP: booster ? 10 : 8,
        engineRating: 16,
      });
      expect(JSON.stringify(loaded.data.unit)).toBe(before);
    },
  );
});
