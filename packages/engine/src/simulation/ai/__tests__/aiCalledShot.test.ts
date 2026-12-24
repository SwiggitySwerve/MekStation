/**
 * The computer's called shots, after MegaMek's bot (48fcb2f64a1b,
 * Princess.java:2626-2919 and 2958-3015).
 */
import { describe, expect, it } from '@jest/globals';

import { Facing, GameSide } from '@/types/gameplay';
import { CALLED_SHOTS } from '@/utils/gameplay/calledShotsId';

import type { IWeapon } from '../types';

import { SeededRandom } from '../../core/SeededRandom';
import { createMinimalUnitState } from '../../runner/SimulationRunnerSupport';
import { withAttackSight } from '../AIAttackSight';
import { projectAIUnit } from '../AIUnitProjection';
import { BotPlayer } from '../BotPlayer';

const weapon = (
  id: string,
  name: string,
  overrides: Partial<IWeapon> = {},
): IWeapon => ({
  id,
  name,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 5,
  heat: 1,
  minRange: 0,
  ammoPerTon: -1,
  destroyed: false,
  ...overrides,
});

const LASER = weapon('laser', 'Medium Laser');

const LOCATIONS = [
  'head',
  'center_torso',
  'left_torso',
  'right_torso',
  'left_arm',
  'right_arm',
  'left_leg',
  'right_leg',
];

function armorOf(value: number, overrides: Record<string, number> = {}) {
  return {
    ...Object.fromEntries(LOCATIONS.map((location) => [location, value])),
    ...overrides,
  };
}

/** The computer's calls on a 'Mech that faces north, two hexes from it. */
function callsOf(options: {
  readonly from?: { q: number; r: number };
  readonly armor?: Record<string, number>;
  readonly weapons?: readonly IWeapon[];
  readonly gunnery?: number;
  readonly rules?: readonly string[];
}) {
  const from = options.from ?? { q: 0, r: -2 };
  const attacker = {
    ...createMinimalUnitState('shooter', GameSide.Player, from),
    ammoState: {
      bin: {
        binId: 'bin',
        weaponType: 'srm-6',
        location: 'right_torso',
        remainingRounds: 15,
        maxRounds: 15,
        isExplosive: true,
      },
    },
  };
  const target = {
    ...createMinimalUnitState('target', GameSide.Opponent, { q: 0, r: 0 }),
    facing: Facing.North,
    armor: options.armor ?? armorOf(20),
    structure: armorOf(10, { head: 3 }),
  };
  const enemy = projectAIUnit(target, [], 4, {});
  const shooter = withAttackSight(
    projectAIUnit(
      { ...attacker, facing: from.r < 0 ? Facing.South : Facing.Northwest },
      options.weapons ?? [LASER],
      options.gunnery ?? 0,
      {},
    ),
    [enemy],
    undefined,
    {
      currentState: {
        units: { shooter: attacker, target },
      } as unknown as Parameters<typeof withAttackSight>[3]['currentState'],
      events: [],
      optionalRules: options.rules ?? [CALLED_SHOTS],
    },
  );
  return new BotPlayer(new SeededRandom(1)).playAttackPhase(shooter, [enemy])
    ?.payload.calledShots;
}

describe("the computer's called shots", () => {
  // From a side it calls toward the rear (Princess.java:2838-2842); from ahead
  // High on weak upper armor or a weak head, Low on weak legs (:2905-2914).
  it.each([
    ['the left side', { from: { q: -2, r: 1 } }, 'right'],
    ['the right side', { from: { q: 2, r: -1 } }, 'left'],
    ['ahead with a weak head', { armor: armorOf(20, { head: 2 }) }, 'high'],
    [
      'ahead with weak legs',
      { armor: armorOf(20, { left_leg: 4, right_leg: 4 }) },
      'low',
    ],
  ] as const)('calls from %s', (_name, options, direction) => {
    expect(callsOf(options)).toEqual({ laser: direction });
  });

  it('calls nothing with the rule off or on a shot that needs more than 2', () => {
    const side = { from: { q: -2, r: 1 } };
    expect(callsOf({ ...side, rules: [] })).toBeUndefined();
    expect(callsOf({ ...side, gunnery: 3 })).toBeUndefined();
  });

  it('allows a cluster weapon two more (Princess.java:2999-3006)', () => {
    // At two hexes the laser needs 0, the two short-ranged weapons 2 more.
    const far = { shortRange: 1, mediumRange: 3, longRange: 5 };
    expect(
      callsOf({
        from: { q: -2, r: 1 },
        gunnery: 2,
        weapons: [
          LASER,
          weapon('short', 'Small Laser', far),
          weapon('srm-6-1', 'SRM 6', { ...far, ammoPerTon: 15 }),
        ],
      }),
    ).toEqual({ laser: 'right', 'srm-6-1': 'right' });
  });
});
