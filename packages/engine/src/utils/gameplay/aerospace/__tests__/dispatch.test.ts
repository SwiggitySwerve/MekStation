/**
 * Aerospace dispatch tests — polymorphic entry points used by the combat engine.
 */

import { AerospaceArc } from '../../../../types/unit/AerospaceInterfaces';
import { UnitType } from '../../../../types/unit/BattleMechInterfaces';
import { dispatchHitLocation, targetIsSmallCraft } from '../dispatch';
import { AerospaceAttackDirection } from '../state';

describe('targetIsSmallCraft', () => {
  it('true only for SMALL_CRAFT', () => {
    expect(targetIsSmallCraft({ unitType: UnitType.SMALL_CRAFT })).toBe(true);
    expect(targetIsSmallCraft({ unitType: UnitType.AEROSPACE })).toBe(false);
  });
});

describe('dispatchHitLocation', () => {
  it('aerospace target returns a hit location', () => {
    const r = dispatchHitLocation({
      target: { unitType: UnitType.AEROSPACE },
      direction: AerospaceAttackDirection.FRONT,
      options: { diceRoller: () => 3 },
    });
    expect(r).not.toBeNull();
    expect(r?.arc).toBeDefined();
  });

  it('Small Craft swaps wings to sides (via dispatch)', () => {
    const r = dispatchHitLocation({
      target: { unitType: UnitType.SMALL_CRAFT },
      direction: AerospaceAttackDirection.SIDE_LEFT,
      options: { diceRoller: () => 3 },
    });
    expect(r).not.toBeNull();
    // On small craft, LEFT_WING should be remapped to LEFT_SIDE by the table.
    expect(r?.arc).not.toBe(AerospaceArc.LEFT_WING);
    expect(r?.arc).not.toBe(AerospaceArc.RIGHT_WING);
  });

  it('non-aerospace returns null (caller uses mech table)', () => {
    const r = dispatchHitLocation({
      target: { unitType: UnitType.BATTLEMECH },
      direction: AerospaceAttackDirection.FRONT,
      options: { diceRoller: () => 3 },
    });
    expect(r).toBeNull();
  });
});
