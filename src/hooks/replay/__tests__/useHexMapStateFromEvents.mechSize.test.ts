/**
 * Replays and online matches build their map tokens from the event log. Each
 * mech keeps the weight class its recorded tonnage implies, as in a local
 * battle, so a light mech is not drawn at the default medium size.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 */
import type { IGameUnit, IMechToken, IUnitGameState } from '@/types/gameplay';

import { unitStateToToken } from '@/lib/gameplay/unitStateToToken';
import { WeightClass } from '@/types/enums/WeightClass';
import {
  Facing,
  GameEventType,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';
import { makeEvent, makeUnit } from './useHexMapStateFromEvents.test-helpers';

type RecordedUnit = Partial<Pick<IGameUnit, 'tonnage' | 'unitType' | 'isQuad'>>;

/** The token a recorded battle shows for one unit. */
function replayToken(unit: RecordedUnit) {
  const created = makeEvent({
    sequence: 0,
    type: GameEventType.GameCreated,
    payload: {
      config: {
        mapRadius: 5,
        turnLimit: 0,
        victoryConditions: ['destruction'],
        optionalRules: [],
      },
      units: [
        makeUnit({ id: 'u1', name: 'Unit', side: GameSide.Player, ...unit }),
      ],
    },
  });
  return deriveHexMapStateFromEvents([created], 0).tokens[0];
}

/** The token a local battle shows for the same unit. */
function localToken({ tonnage, unitType, isQuad }: RecordedUnit) {
  const state: IUnitGameState = {
    id: 'u1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    isQuad,
  };
  return unitStateToToken('u1', state, {
    name: 'Unit',
    side: GameSide.Player,
    unitType,
    tonnage,
  });
}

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
