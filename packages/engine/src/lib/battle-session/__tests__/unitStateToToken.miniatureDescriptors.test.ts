/**
 * Live miniature descriptors: a visible BattleMech token carries the weight
 * class its known tonnage implies and its represented quad flag, so a Wasp
 * and a Wolverine no longer render the same size. Unknown stays unknown and
 * fog redaction is unchanged.
 */

import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, type IUnitGameState } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import { unitStateToToken } from '../unitStateToToken';
import { opponentUnitState } from './opponentUnitState.test-helpers';

const INFO = { name: 'Wasp WSP-1A', side: GameSide.Opponent };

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
      opponentUnitState({ unitType: 'BattleMech', tonnage }),
      INFO,
    );
    expect(token).toHaveProperty('weightClass', weightClass);
  });

  it('uses the session unit tonnage when state carries none', () => {
    const token = unitStateToToken('unit-1', opponentUnitState(), {
      ...INFO,
      tonnage: 20,
    });
    expect(token).toHaveProperty('weightClass', WeightClass.LIGHT);
  });

  it('prefers the state tonnage over the session unit tonnage', () => {
    const token = unitStateToToken(
      'unit-1',
      opponentUnitState({ tonnage: 75 }),
      {
        ...INFO,
        tonnage: 20,
      },
    );
    expect(token).toHaveProperty('weightClass', WeightClass.HEAVY);
  });

  it('projects the represented quad chassis flag', () => {
    const token = unitStateToToken(
      'unit-1',
      opponentUnitState({ tonnage: 50, isQuad: true }),
      { name: 'Scorpion SCP-1N', side: GameSide.Opponent },
    );
    expect(token).toHaveProperty('isQuad', true);
    expect(
      unitStateToToken('unit-1', opponentUnitState({ isQuad: false }), INFO),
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
    const token = unitStateToToken(
      'unit-1',
      opponentUnitState({ tonnage }),
      INFO,
    );
    expect(token).not.toHaveProperty('weightClass');
  });

  it('does not guess a class from the unit name', () => {
    const token = unitStateToToken('unit-1', opponentUnitState(), {
      name: 'Atlas AS7-D',
      side: GameSide.Opponent,
    });
    expect(token).not.toHaveProperty('weightClass');
    expect(token).not.toHaveProperty('isQuad');
  });

  it('adds nothing to a hidden contact', () => {
    const token = unitStateToToken(
      'unit-1',
      opponentUnitState({ tonnage: 20, isQuad: true }),
      INFO,
      {},
      { fogStatus: 'hidden' },
      true,
    );
    expect(token).not.toHaveProperty('weightClass');
    expect(token).not.toHaveProperty('isQuad');
  });

  it('adds nothing to a last-known contact, even unredacted', () => {
    const token = unitStateToToken(
      'unit-1',
      opponentUnitState({ tonnage: 20, isQuad: true }),
      INFO,
      {},
      { fogStatus: 'lastKnown', lastKnownPosition: { q: 3, r: 3 } },
      false,
    );
    expect(token).not.toHaveProperty('weightClass');
    expect(token).not.toHaveProperty('isQuad');
  });

  it('keeps descriptors on a contact the viewer can see', () => {
    const token = unitStateToToken(
      'unit-1',
      opponentUnitState({ tonnage: 20 }),
      INFO,
      {},
      { fogStatus: 'visible', sensorRange: 10 },
    );
    expect(token).toHaveProperty('weightClass', WeightClass.LIGHT);
  });

  it('adds nothing to a non-mech token', () => {
    const fallbackVehicle = unitStateToToken(
      'unit-1',
      opponentUnitState({ unitType: 'Vehicle', tonnage: 20, isQuad: true }),
      INFO,
    );
    expect(fallbackVehicle).not.toHaveProperty('weightClass');
    expect(fallbackVehicle).not.toHaveProperty('isQuad');

    const vehicle = unitStateToToken(
      'unit-1',
      opponentUnitState({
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
    expect(vehicle).not.toHaveProperty('weightClass');
  });

  it('adds nothing when the unit type is not a BattleMech family type', () => {
    const token = unitStateToToken(
      'unit-1',
      opponentUnitState({ unitType: 'Mystery Platform', tonnage: 20 }),
      INFO,
    );
    expect(token).not.toHaveProperty('weightClass');
  });
});
