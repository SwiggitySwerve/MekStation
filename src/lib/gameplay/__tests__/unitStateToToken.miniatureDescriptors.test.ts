/**
 * Live miniature descriptors: a visible BattleMech token carries the weight
 * class its known tonnage implies and its represented quad flag, so a Wasp
 * and a Wolverine no longer render the same size. Unknown stays unknown and
 * fog redaction is unchanged.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { WeightClass } from '@/types/enums/WeightClass';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IUnitGameState,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import { unitStateToToken } from '../unitStateToToken';

function state(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    id: 'unit-1',
    side: GameSide.Opponent,
    position: { q: 1, r: 1 },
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
    ...overrides,
  };
}

const INFO = { name: 'Wasp WSP-1A', side: GameSide.Opponent };

function fields(token: ReturnType<typeof unitStateToToken>) {
  return token as unknown as Record<string, unknown>;
}

describe('unitStateToToken live miniature descriptors', () => {
  it.each([
    [20, WeightClass.LIGHT],
    [35, WeightClass.LIGHT],
    [55, WeightClass.MEDIUM],
    [75, WeightClass.HEAVY],
    [100, WeightClass.ASSAULT],
  ])('a visible %it BattleMech carries %s', (tonnage, weightClass) => {
    const token = unitStateToToken(
      'unit-1',
      state({ unitType: 'BattleMech', tonnage }),
      INFO,
    );
    expect(fields(token).weightClass).toBe(weightClass);
  });

  it('separates a Wasp from a Wolverine', () => {
    const wasp = unitStateToToken('a', state({ tonnage: 20 }), INFO);
    const wolverine = unitStateToToken('b', state({ tonnage: 55 }), {
      name: 'Wolverine WVR-6R',
      side: GameSide.Player,
    });
    expect(fields(wasp).weightClass).toBe(WeightClass.LIGHT);
    expect(fields(wolverine).weightClass).toBe(WeightClass.MEDIUM);
  });

  it('uses the session unit tonnage when state carries none', () => {
    const token = unitStateToToken('unit-1', state(), {
      ...INFO,
      tonnage: 20,
    });
    expect(fields(token).weightClass).toBe(WeightClass.LIGHT);
  });

  it('prefers the state tonnage over the session unit tonnage', () => {
    const token = unitStateToToken('unit-1', state({ tonnage: 75 }), {
      ...INFO,
      tonnage: 20,
    });
    expect(fields(token).weightClass).toBe(WeightClass.HEAVY);
  });

  it('projects the represented quad chassis flag', () => {
    const token = unitStateToToken(
      'unit-1',
      state({ tonnage: 50, isQuad: true }),
      { name: 'Scorpion SCP-1N', side: GameSide.Opponent },
    );
    expect(fields(token).isQuad).toBe(true);
    expect(
      fields(unitStateToToken('unit-1', state({ isQuad: false }), INFO)),
    ).not.toHaveProperty('isQuad');
  });

  it.each([
    ['no tonnage', undefined],
    ['a zero tonnage', 0],
    ['a fractional tonnage', 22.5],
    ['an off-step tonnage', 37],
    ['a non-finite tonnage', Number.NaN],
    ['a tonnage above the mech range', 205],
  ])('keeps the class unknown for %s', (_label, tonnage) => {
    const token = unitStateToToken('unit-1', state({ tonnage }), INFO);
    expect(fields(token)).not.toHaveProperty('weightClass');
  });

  it('does not guess a class from the unit name', () => {
    const token = unitStateToToken('unit-1', state(), {
      name: 'Atlas AS7-D',
      side: GameSide.Opponent,
    });
    expect(fields(token)).not.toHaveProperty('weightClass');
    expect(fields(token)).not.toHaveProperty('isQuad');
  });

  it('adds nothing to a hidden contact', () => {
    const token = unitStateToToken(
      'unit-1',
      state({ tonnage: 20, isQuad: true }),
      INFO,
      {},
      { fogStatus: 'hidden' },
      true,
    );
    expect(fields(token)).not.toHaveProperty('weightClass');
    expect(fields(token)).not.toHaveProperty('isQuad');
  });

  it('adds nothing to a last-known contact, even unredacted', () => {
    const token = unitStateToToken(
      'unit-1',
      state({ tonnage: 20, isQuad: true }),
      INFO,
      {},
      { fogStatus: 'lastKnown', lastKnownPosition: { q: 3, r: 3 } },
      false,
    );
    expect(fields(token)).not.toHaveProperty('weightClass');
    expect(fields(token)).not.toHaveProperty('isQuad');
  });

  it('keeps descriptors on a contact the viewer can see', () => {
    const token = unitStateToToken(
      'unit-1',
      state({ tonnage: 20 }),
      INFO,
      {},
      { fogStatus: 'visible', sensorRange: 10 },
    );
    expect(fields(token).weightClass).toBe(WeightClass.LIGHT);
  });

  it('adds nothing to a non-mech token', () => {
    const fallbackVehicle = unitStateToToken(
      'unit-1',
      state({ unitType: 'Vehicle', tonnage: 20, isQuad: true }),
      INFO,
    );
    expect(fields(fallbackVehicle)).not.toHaveProperty('weightClass');
    expect(fields(fallbackVehicle)).not.toHaveProperty('isQuad');

    const vehicle = unitStateToToken(
      'unit-1',
      state({
        tonnage: 20,
        combatState: {
          kind: 'vehicle',
          state: createVehicleCombatState({
            unitId: 'unit-1',
            motionType: GroundMotionType.TRACKED,
            originalCruiseMP: 4,
            armor: {},
            structure: {},
          }),
        },
      }),
      INFO,
    );
    expect(fields(vehicle)).not.toHaveProperty('weightClass');
  });

  it('adds nothing when the unit type is not a BattleMech family type', () => {
    const token = unitStateToToken(
      'unit-1',
      state({ unitType: 'Mystery Platform', tonnage: 20 }),
      INFO,
    );
    expect(fields(token)).not.toHaveProperty('weightClass');
  });
});
