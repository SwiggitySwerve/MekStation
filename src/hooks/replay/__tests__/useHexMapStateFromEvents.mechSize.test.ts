/**
 * Replays and online matches build their map tokens from the event log. Each
 * mech keeps the weight class its recorded tonnage implies, as in a local
 * battle, so a light mech is not drawn at the default medium size.
 */
import type { IMechToken } from '@/types/gameplay';

import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  localToken,
  type RecordedUnit,
  replayToken,
} from './useHexMapStateFromEvents.test-helpers';

const size = (token: object) => (token as IMechToken).weightClass;

describe('mech size in replays and online matches', () => {
  it.each([
    [20, WeightClass.LIGHT],
    [55, WeightClass.MEDIUM],
    [75, WeightClass.HEAVY],
    [100, WeightClass.ASSAULT],
  ])('draws a %s-ton mech as %s', (tonnage, weightClass) => {
    expect(size(replayToken({ tonnage }))).toBe(weightClass);
  });

  it.each<[string, RecordedUnit]>([
    ['a light mech', { tonnage: 20, unitType: UnitType.BATTLEMECH }],
    ['an assault OmniMech', { tonnage: 100, unitType: UnitType.OMNIMECH }],
    ['a quad', { tonnage: 80, unitType: UnitType.BATTLEMECH, isQuad: true }],
    ['a recording without tonnage', { unitType: UnitType.BATTLEMECH }],
    ['an impossible tonnage', { tonnage: 23 }],
    ['a vehicle', { tonnage: 60, unitType: UnitType.VEHICLE }],
  ])('gives %s the size a local battle gives it', (_name, unit) => {
    expect(size(replayToken(unit))).toBe(size(localToken(unit)));
  });

  it('leaves a mech without recorded tonnage at the default size', () => {
    expect(replayToken({})).not.toHaveProperty('weightClass');
  });
});
