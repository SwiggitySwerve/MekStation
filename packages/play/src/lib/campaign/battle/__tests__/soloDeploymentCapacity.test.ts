/**
 * One selection count sizes both solo formations and both deployment halves.
 * These checks pin the shared capacity to the formation slot table and to
 * the launch placement it reuses.
 */
import { ForceType } from '@/types/force';
import { GameSide } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { deployPlacementsFor } from '@/utils/gameplay/deployPlacement';

import {
  SOLO_DEPLOYMENT_MAX_UNITS,
  soloDeploymentCapacityError,
  soloFormationFor,
} from '../soloDeploymentCapacity';

/** The launch placement for `count` units on each side. */
function launchPlaces(count: number, radius: number): boolean {
  const units = [
    ...Array.from({ length: count }, () => ({ side: GameSide.Player })),
    ...Array.from({ length: count }, () => ({ side: GameSide.Opponent })),
  ];
  try {
    deployPlacementsFor(units, hexagonOf(radius));
    return true;
  } catch {
    return false;
  }
}

/** The enrollment schema admits this many roster units. */
const ENROLLMENT_LIMIT = 64;

describe('solo deployment capacity', () => {
  it('uses the smallest lance, company or battalion that holds the selection', () => {
    expect(SOLO_DEPLOYMENT_MAX_UNITS).toBe(36);
    expect(
      [1, 4, 5, 12, 13, 36, 37, ENROLLMENT_LIMIT].map(soloFormationFor),
    ).toEqual([
      ForceType.Lance,
      ForceType.Lance,
      ForceType.Company,
      ForceType.Company,
      ForceType.Battalion,
      ForceType.Battalion,
      undefined,
      undefined,
    ]);
  });

  it('refuses any selection beyond the battalion, up to a full enrolled roster, on every map', () => {
    for (const count of [37, 40, ENROLLMENT_LIMIT])
      for (const radius of [1, 5, 50])
        expect(soloDeploymentCapacityError(count, radius)).toBe(
          'Too many units for one formation. Choose at most 36 units.',
        );
  });

  it.each([
    [1, 2],
    [2, 7],
    [3, 15],
    [4, 26],
    [5, 36],
    [8, 36],
    [50, 36],
  ])('at radius %i accepts up to %i units per side', (radius, most) => {
    expect(soloDeploymentCapacityError(most, radius)).toBeUndefined();
    expect(soloDeploymentCapacityError(most + 1, radius)).toEqual(
      expect.any(String),
    );
  });

  it('agrees with the launch placement for every formation-sized selection on small and default maps', () => {
    for (let radius = 1; radius <= 8; radius += 1)
      for (let count = 1; count <= SOLO_DEPLOYMENT_MAX_UNITS; count += 1)
        expect([
          radius,
          count,
          soloDeploymentCapacityError(count, radius) === undefined,
        ]).toEqual([radius, count, launchPlaces(count, radius)]);
  });

  it('names the most units the map holds and the smallest map that holds the selection', () => {
    expect(soloDeploymentCapacityError(3, 1)).toBe(
      'Force does not fit its deployment zone. To deploy, choose at most 2 units or set the map radius to at least 2 hexes.',
    );
    expect(soloDeploymentCapacityError(16, 3)).toBe(
      'Force does not fit its deployment zone. To deploy, choose at most 15 units or set the map radius to at least 4 hexes.',
    );
    expect(soloDeploymentCapacityError(36, 4)).toBe(
      'Force does not fit its deployment zone. To deploy, choose at most 26 units or set the map radius to at least 5 hexes.',
    );
  });

  it('leaves empty selections and invalid maps to their own checks', () => {
    expect(soloDeploymentCapacityError(0, 1)).toBeUndefined();
    expect(soloDeploymentCapacityError(3, 0)).toBeUndefined();
    expect(soloDeploymentCapacityError(3, 51)).toBeUndefined();
    expect(soloDeploymentCapacityError(3, 1.5)).toBeUndefined();
  });

  it('counts the room of a long and a wide map, and asks for no larger radius', () => {
    const wide = { radius: 2, halfWidth: 8 };
    expect(soloDeploymentCapacityError(14, 2)).toContain('does not fit');
    expect(soloDeploymentCapacityError(14, wide)).toBeUndefined();
    const narrow = soloDeploymentCapacityError(36, { radius: 4, halfWidth: 1 });
    expect(narrow).toContain('choose at most');
    expect(narrow).not.toContain('radius');
  });
});
