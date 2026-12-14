/**
 * Focused tests: AI ranged attack distance uses the nearest occupied hex of a
 * grounded DropShip, for both attacker and target, while LOS, aim and every
 * other unit keep the center hex.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/compute/Compute.java:2003-2017` (grounded
 *   DropShip attacker and target both use their secondary positions)
 * - `megamek/src/megamek/common/compute/Compute.java:2114-2124`
 *   (`smallestDistance` over both position sets)
 * - `megamek/src/megamek/common/units/Dropship.java:581-589` (altitude 0
 *   secondary positions: center plus the six neighbors)
 */

import { describe, expect, it } from '@jest/globals';

import type { IUnitGameState } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';

import type { IAIUnitState, IWeapon } from '../types';

import { createMinimalUnitState } from '../../runner/SimulationRunnerSupport';
import { expectedDamage } from '../AIFireCoordinator';
import { estimateAIAttackToHit } from '../AITargetToHitEstimate';
import { buildThreatMap } from '../AIThreatMap';
import { projectAIUnit } from '../AIUnitProjection';
import { AttackAI } from '../AttackAI';
import {
  filterPlannableWeapons,
  selectPlannableWeapons,
} from '../AttackAIWeaponSelection';

function weapon(overrides: Partial<IWeapon> & { id: string }): IWeapon {
  return {
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    ...overrides,
  };
}

const LASER = weapon({ id: 'laser' });

function dropShip(
  id: string,
  side: GameSide,
  r: number,
  altitude: number,
): IUnitGameState {
  return {
    ...createMinimalUnitState(id, side, { q: 0, r }),
    unitType: 'DropShip',
    // Hull shape and side armor make a grounded DropShip a native target.
    motionType: AerospaceMotionType.SPHEROID,
    combatState: {
      kind: 'aero',
      state: createAerospaceCombatState({
        maxSI: 10,
        armorByArc: { nose: 20, leftSide: 20, rightSide: 20, aft: 20 },
        heatSinks: 20,
        fuelPoints: 100,
        safeThrust: 3,
        maxThrust: 5,
        altitude,
      }),
    },
  };
}

function project(
  unit: IUnitGameState,
  weapons: readonly IWeapon[] = [LASER],
): IAIUnitState {
  return projectAIUnit(unit, weapons, 4, {});
}

function mech(id: string, side: GameSide, r: number): IAIUnitState {
  return project(createMinimalUnitState(id, side, { q: 0, r }));
}

const shooter = mech('shooter', GameSide.Player, 0);
// Center 10 hexes away; nearest footprint hex (q 0, r 9) is 9 away.
const groundedTarget = project(dropShip('ship', GameSide.Opponent, 10, 0));
const airborneTarget = project(dropShip('flyer', GameSide.Opponent, 10, 1));

describe('AI ranged attack distance to a grounded DropShip footprint', () => {
  it('projects grounded and airborne flight state from the represented aero state', () => {
    expect(groundedTarget.isAirborne).toBe(false);
    expect(airborneTarget.isAirborne).toBe(true);
  });

  it('targets a grounded DropShip whose center is already in range', () => {
    const near = project(dropShip('near', GameSide.Opponent, 9, 0));
    expect(
      new AttackAI().getValidTargets(shooter, [near]).map((u) => u.unitId),
    ).toEqual(['near']);
    expect(filterPlannableWeapons(shooter, near)).toEqual([LASER]);
  });

  it('treats a grounded DropShip target as in range by its nearest hex', () => {
    const ai = new AttackAI();
    expect(
      ai
        .getValidTargets(shooter, [shooter, groundedTarget])
        .map((u) => u.unitId),
    ).toEqual(['ship']);
    expect(filterPlannableWeapons(shooter, groundedTarget)).toEqual([LASER]);
    expect(expectedDamage(shooter, groundedTarget)).toBeGreaterThan(0);
    expect(
      buildThreatMap([shooter], [groundedTarget])[0]?.engageableBy,
    ).toEqual(['shooter']);
  });

  it('lets a grounded DropShip attacker measure from its nearest hex', () => {
    const ship = project(dropShip('ship', GameSide.Player, 0, 0));
    const enemy = mech('enemy', GameSide.Opponent, 10);
    expect(
      new AttackAI().getValidTargets(ship, [enemy]).map((u) => u.unitId),
    ).toEqual(['enemy']);
    expect(filterPlannableWeapons(ship, enemy)).toEqual([LASER]);
  });

  it('measures grounded DropShip to grounded DropShip from both footprints', () => {
    const ship = project(dropShip('ours', GameSide.Player, 0, 0));
    // Centers 11 apart; nearest footprint hexes are 9 apart.
    const enemy = project(dropShip('theirs', GameSide.Opponent, 11, 0));
    expect(filterPlannableWeapons(ship, enemy)).toEqual([LASER]);
  });

  it('uses footprint distance for the range bracket in the estimate', () => {
    // Center 7 (long) and center 6 (medium) both have a nearest footprint
    // hex at medium range (6 and 5), so the same ship gets the same number.
    const target = project(dropShip('ship', GameSide.Opponent, 7, 0));
    const atMedium = project(dropShip('near', GameSide.Opponent, 6, 0));
    expect(
      estimateAIAttackToHit(shooter, target, { weapon: LASER }).finalToHit,
    ).toBe(
      estimateAIAttackToHit(shooter, atMedium, { weapon: LASER }).finalToHit,
    );
  });

  it('applies minimum range to the footprint distance', () => {
    const ppc = weapon({
      id: 'ppc',
      name: 'PPC',
      damage: 10,
      heat: 10,
      minRange: 3,
      shortRange: 6,
      mediumRange: 12,
      longRange: 18,
    });
    // Center 4 (beyond minimum range 3), nearest footprint hex 3 (inside it).
    const target = project(dropShip('ship', GameSide.Opponent, 4, 0));
    const armed = project(
      createMinimalUnitState('ppc-boat', GameSide.Player, { q: 0, r: 0 }),
      [ppc, LASER],
    );
    expect(selectPlannableWeapons(armed, target).map((w) => w.id)).toEqual([
      'laser',
    ]);
  });

  it('keeps center distance for an airborne DropShip', () => {
    expect(new AttackAI().getValidTargets(shooter, [airborneTarget])).toEqual(
      [],
    );
    expect(filterPlannableWeapons(shooter, airborneTarget)).toEqual([]);
    expect(expectedDamage(shooter, airborneTarget)).toBe(0);
  });
});
