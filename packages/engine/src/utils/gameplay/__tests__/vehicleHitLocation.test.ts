/** Where a shot at a vehicle lands (Total Warfare, MegaMek 48fcb2f64). */

import {
  determineVehicleHitLocation,
  determineVehicleHitLocationFromRoll,
} from '../vehicleHitLocation';

type Dice = readonly [number, number];
const DICE: Readonly<Record<number, Dice>> = {
  2: [1, 1],
  3: [1, 2],
  4: [2, 2],
  5: [2, 3],
  6: [3, 3],
  7: [3, 4],
  8: [4, 4],
  9: [4, 5],
  10: [5, 5],
  11: [5, 6],
  12: [6, 6],
};
const ROLLS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** The location of every roll from 2 to 12; `*` marks a critical hit. */
function column(
  direction: 'front' | 'left' | 'right' | 'rear',
  options: Parameters<typeof determineVehicleHitLocationFromRoll>[2],
): string {
  return ROLLS.map((roll) => {
    const hit = determineVehicleHitLocationFromRoll(
      direction,
      DICE[roll],
      options,
    );
    return hit.location + (hit.isTAC ? '*' : '');
  }).join(' ');
}

describe('vehicleHitLocation', () => {
  // Total Warfare, Combat Vehicle Hit Location Table; Tank.java:1314-1468.
  it.each([
    [
      'front',
      'front* front front right_side front front front left_side turret turret turret*',
    ],
    [
      'rear',
      'rear* rear rear left_side rear rear rear right_side turret turret turret*',
    ],
    [
      'left',
      'left_side* left_side left_side front left_side left_side left_side* rear turret turret turret*',
    ],
    [
      'right',
      'right_side* right_side right_side front right_side right_side right_side* rear turret turret turret*',
    ],
  ] as const)('reads the %s column', (direction, expected) => {
    expect(column(direction, { hasTurret: true })).toBe(expected);
  });

  it('strikes the hull where a tank has no turret', () => {
    expect(column('front', {})).toBe(
      'front* front front right_side front front front left_side front front front*',
    );
    expect(column('left', {})).toBe(
      'left_side* left_side left_side front left_side left_side left_side* rear left_side left_side left_side*',
    );
  });

  // VTOL.java:208-277.
  it.each([
    [
      'front',
      'front* rotor rotor right_side front front front left_side rotor rotor rotor*',
    ],
    [
      'rear',
      'rear* rotor rotor right_side rear rear rear left_side rotor rotor rotor*',
    ],
    [
      'left',
      'left_side* rotor rotor front left_side left_side left_side* rear rotor rotor rotor*',
    ],
  ] as const)('reads the VTOL %s column', (direction, expected) => {
    expect(column(direction, { isVTOL: true })).toBe(expected);
    // Only the 4 finds a turret.
    expect(column(direction, { isVTOL: true, hasTurret: true })).toBe(
      expected.replace('rotor rotor', 'rotor turret'),
    );
  });

  it('hits one of two turrets on another die', () => {
    const hit = (die: number, direction: 'front' | 'left' | 'rear') =>
      determineVehicleHitLocationFromRoll(
        direction,
        DICE[10],
        { hasTurret: true, hasSecondTurret: true },
        () => die,
      ).location;
    // Front takes 2 off the die and rear adds 2 (Tank.java:1427-1440).
    expect([hit(5, 'front'), hit(6, 'front')]).toEqual(['turret_2', 'turret']);
    expect([hit(3, 'left'), hit(4, 'left')]).toEqual(['turret_2', 'turret']);
    expect([hit(1, 'rear'), hit(2, 'rear')]).toEqual(['turret_2', 'turret']);
  });

  describe('hull-down vehicle fixed locations', () => {
    it('fixes front protected hits to turret without consuming dice when turreted', () => {
      const diceRoller = jest.fn(() => 6);

      const result = determineVehicleHitLocation('front', diceRoller, {
        hasTurret: true,
        hullDown: { active: true },
      });

      expect(diceRoller).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        dice: [0, 0],
        roll: 0,
        direction: 'front',
        location: 'turret',
        isTAC: false,
        hullDownFixedLocation: true,
        hullDownReason: 'vehicle-hull-down-fixed-location',
      });
    });

    it('fixes side protected hits to the incoming side when no turret is available', () => {
      const result = determineVehicleHitLocationFromRoll('left', [6, 6], {
        hullDown: { active: true },
      });

      expect(result).toMatchObject({
        dice: [6, 6],
        roll: 12,
        direction: 'left',
        location: 'left_side',
        isTAC: false,
        hullDownFixedLocation: true,
      });
    });

    it('uses the normal rear table when a non-backed hull-down vehicle is hit from behind', () => {
      const diceRoller = jest
        .fn()
        .mockReturnValueOnce(6)
        .mockReturnValueOnce(6);

      const result = determineVehicleHitLocation('rear', diceRoller, {
        hasTurret: true,
        hullDown: { active: true },
      });

      expect(diceRoller).toHaveBeenCalledTimes(2);
      expect(result.location).toBe('turret');
      expect(result.isTAC).toBe(true);
      expect(result.hullDownFixedLocation).toBeUndefined();
    });

    it('flips the protected direction when the vehicle backed into hull-down', () => {
      const rearResult = determineVehicleHitLocationFromRoll('rear', [6, 6], {
        hasTurret: true,
        hullDown: { active: true, backedIntoHullDown: true },
      });
      const frontResult = determineVehicleHitLocationFromRoll('front', [6, 6], {
        hasTurret: true,
        hullDown: { active: true, backedIntoHullDown: true },
      });

      expect(rearResult).toMatchObject({
        location: 'turret',
        isTAC: false,
        hullDownFixedLocation: true,
      });
      expect(frontResult).toMatchObject({
        location: 'turret',
        isTAC: true,
      });
      expect(frontResult.hullDownFixedLocation).toBeUndefined();
    });

    it('keeps VTOL rotor redirection on normal-table branches only', () => {
      const protectedFront = determineVehicleHitLocationFromRoll(
        'front',
        [6, 6],
        {
          isVTOL: true,
          hullDown: { active: true },
        },
      );
      const exposedRear = determineVehicleHitLocationFromRoll('rear', [6, 6], {
        isVTOL: true,
        hullDown: { active: true },
      });

      expect(protectedFront.location).toBe('front');
      expect(protectedFront.hullDownFixedLocation).toBe(true);
      expect(exposedRear.location).toBe('rotor');
      expect(exposedRear.hullDownFixedLocation).toBeUndefined();
    });
  });
});
