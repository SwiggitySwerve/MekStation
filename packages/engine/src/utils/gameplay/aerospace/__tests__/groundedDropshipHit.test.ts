/**
 * Grounded DropShip Hit-Location & Control-Roll Exclusion Tests
 *
 * Verifies the pure grounded DropShip hit-location owner against pinned MegaMek
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`ComputeSideTable.java:138`,
 * `Entity.java:13419-13520`, `Dropship.java:658-738`, `SmallCraft.java:77-78,418-635`,
 * `TWGameManager.java:17895`) and the explicit `groundedDropShip` control-roll
 * exclusion in `aerospaceResolveDamage`.
 */

import { Facing } from '@/types/gameplay';
import { AerospaceArc } from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import { aerospaceResolveDamage } from '../damage';
import { AerospaceEventType } from '../events';
import {
  resolveDropshipIsSpheroid,
  resolveGroundedDropshipIncomingDirection,
  resolveSmallCraftHitLocationArc,
  rollGroundedDropshipHit,
  type GroundedDropshipDividedLosPreference,
} from '../groundedDropshipHit';
import { AerospaceAttackDirection, createAerospaceCombatState } from '../state';

function sequenceRoller(values: readonly number[]): {
  readonly roller: () => number;
  readonly drawCount: () => number;
} {
  let index = 0;
  return {
    roller: () => {
      if (index >= values.length) {
        throw new Error(
          `Unexpected extra die draw #${index + 1} (only ${values.length} provided)`,
        );
      }
      const value = values[index];
      index += 1;
      return value;
    },
    drawCount: () => index,
  };
}

describe('resolveDropshipIsSpheroid', () => {
  it('maps explicit AerospaceMotionType values without guessing', () => {
    expect(resolveDropshipIsSpheroid(AerospaceMotionType.SPHEROID)).toBe(true);
    expect(resolveDropshipIsSpheroid(AerospaceMotionType.AERODYNE)).toBe(false);
  });

  it('returns undefined when motion type is missing or not a DropShip hull shape', () => {
    expect(resolveDropshipIsSpheroid(undefined)).toBeUndefined();
    expect(resolveDropshipIsSpheroid('')).toBeUndefined();
    expect(resolveDropshipIsSpheroid('Wheeled')).toBeUndefined();
    expect(resolveDropshipIsSpheroid('spheroid')).toBeUndefined();
  });
});

describe('resolveGroundedDropshipIncomingDirection — grounded Aerodyne (Entity.java:13491-13519)', () => {
  const center = { q: 0, r: 0 };

  it.each([
    ['N (0°)', { q: 0, r: -1 }, AerospaceAttackDirection.FRONT],
    // Bearing 60° (NE) -> SIDE_RIGHT (discriminates from BattleMech 120° front arc!)
    ['NE (60°)', { q: 1, r: -1 }, AerospaceAttackDirection.SIDE_RIGHT],
    ['SE (120°)', { q: 1, r: 0 }, AerospaceAttackDirection.SIDE_RIGHT],
    ['S (180°)', { q: 0, r: 1 }, AerospaceAttackDirection.REAR],
    ['SW (240°)', { q: -1, r: 1 }, AerospaceAttackDirection.SIDE_LEFT],
    // Bearing 300° (NW) -> SIDE_LEFT (discriminates from BattleMech 120° front arc!)
    ['NW (300°)', { q: -1, r: 0 }, AerospaceAttackDirection.SIDE_LEFT],
  ] as const)(
    'Facing.North %s resolves to %s',
    (_label, attacker, expected) => {
      expect(
        resolveGroundedDropshipIncomingDirection({
          attackerPosition: attacker,
          targetPosition: center,
          facing: Facing.North,
          isSpheroid: false,
        }),
      ).toBe(expected);
    },
  );

  it.each([
    // 30° boundary: equal/right -> FRONT, left -> SIDE_RIGHT
    ['30° equal', { q: 1, r: -2 }, 'equal', AerospaceAttackDirection.FRONT],
    ['30° left', { q: 1, r: -2 }, 'left', AerospaceAttackDirection.SIDE_RIGHT],
    ['30° right', { q: 1, r: -2 }, 'right', AerospaceAttackDirection.FRONT],
    // 150° boundary: equal/right -> SIDE_RIGHT, left -> REAR
    [
      '150° equal',
      { q: 1, r: 1 },
      'equal',
      AerospaceAttackDirection.SIDE_RIGHT,
    ],
    ['150° left', { q: 1, r: 1 }, 'left', AerospaceAttackDirection.REAR],
    [
      '150° right',
      { q: 1, r: 1 },
      'right',
      AerospaceAttackDirection.SIDE_RIGHT,
    ],
    // 210° boundary: equal/left -> SIDE_LEFT, right -> REAR
    [
      '210° equal',
      { q: -1, r: 2 },
      'equal',
      AerospaceAttackDirection.SIDE_LEFT,
    ],
    ['210° left', { q: -1, r: 2 }, 'left', AerospaceAttackDirection.SIDE_LEFT],
    ['210° right', { q: -1, r: 2 }, 'right', AerospaceAttackDirection.REAR],
    // 330° boundary: equal/left -> FRONT, right -> SIDE_LEFT
    ['330° equal', { q: -1, r: -1 }, 'equal', AerospaceAttackDirection.FRONT],
    ['330° left', { q: -1, r: -1 }, 'left', AerospaceAttackDirection.FRONT],
    [
      '330° right',
      { q: -1, r: -1 },
      'right',
      AerospaceAttackDirection.SIDE_LEFT,
    ],
  ] as const)(
    'boundary %s resolves to %s',
    (
      _label,
      attacker,
      pref: GroundedDropshipDividedLosPreference,
      expected,
    ) => {
      expect(
        resolveGroundedDropshipIncomingDirection({
          attackerPosition: attacker,
          targetPosition: center,
          facing: Facing.North,
          isSpheroid: false,
          dividedLosPreference: pref,
        }),
      ).toBe(expected);
    },
  );

  // DropShip centered at (1, 1) facing Southeast (120°).
  it.each([
    [
      'directly SE (bearing 120°, fa = 0°)',
      { q: 2, r: 1 },
      AerospaceAttackDirection.FRONT,
    ],
    [
      'directly N of center (bearing 0°, fa = 240°)',
      { q: 1, r: 0 },
      AerospaceAttackDirection.SIDE_LEFT,
    ],
    [
      'directly S of center (bearing 180°, fa = 60°)',
      { q: 1, r: 2 },
      AerospaceAttackDirection.SIDE_RIGHT,
    ],
    [
      'directly NW of center (bearing 300°, fa = 180°)',
      { q: 0, r: 1 },
      AerospaceAttackDirection.REAR,
    ],
  ])(
    'rotates for a Southeast facing: attacker %s resolves to %s',
    (_label, attackerPosition, expected) => {
      expect(
        resolveGroundedDropshipIncomingDirection({
          attackerPosition,
          targetPosition: { q: 1, r: 1 },
          facing: Facing.Southeast,
          isSpheroid: false,
        }),
      ).toBe(expected);
    },
  );
});

describe('resolveGroundedDropshipIncomingDirection — grounded Spheroid (Entity.java:13485-13490)', () => {
  const center = { q: 0, r: 0 };

  it.each([
    [
      '0° (N) -> SIDE_RIGHT',
      { q: 0, r: -1 },
      AerospaceAttackDirection.SIDE_RIGHT,
    ],
    ['30° -> SIDE_RIGHT', { q: 1, r: -2 }, AerospaceAttackDirection.SIDE_RIGHT],
    [
      '60° (NE) -> SIDE_RIGHT',
      { q: 1, r: -1 },
      AerospaceAttackDirection.SIDE_RIGHT,
    ],
    [
      '90° (E) -> SIDE_RIGHT',
      { q: 2, r: -1 },
      AerospaceAttackDirection.SIDE_RIGHT,
    ],
    ['150° -> SIDE_RIGHT', { q: 1, r: 1 }, AerospaceAttackDirection.SIDE_RIGHT],
    [
      '180° (S) -> SIDE_LEFT',
      { q: 0, r: 1 },
      AerospaceAttackDirection.SIDE_LEFT,
    ],
    ['210° -> SIDE_LEFT', { q: -1, r: 2 }, AerospaceAttackDirection.SIDE_LEFT],
    [
      '240° (SW) -> SIDE_LEFT',
      { q: -1, r: 1 },
      AerospaceAttackDirection.SIDE_LEFT,
    ],
    [
      '270° (W) -> SIDE_LEFT',
      { q: -2, r: 1 },
      AerospaceAttackDirection.SIDE_LEFT,
    ],
    [
      '300° (NW) -> SIDE_LEFT',
      { q: -1, r: 0 },
      AerospaceAttackDirection.SIDE_LEFT,
    ],
    ['330° -> SIDE_LEFT', { q: -1, r: -1 }, AerospaceAttackDirection.SIDE_LEFT],
  ] as const)('Facing.North %s', (_label, attacker, expected) => {
    expect(
      resolveGroundedDropshipIncomingDirection({
        attackerPosition: attacker,
        targetPosition: center,
        facing: Facing.North,
        isSpheroid: true,
      }),
    ).toBe(expected);
  });

  it('ignores dividedLosPreference on spheroids and rotates with facing', () => {
    // At Facing.South (180°), attacker due South (0, 1) has fa = 0° -> SIDE_RIGHT.
    expect(
      resolveGroundedDropshipIncomingDirection({
        attackerPosition: { q: 0, r: 1 },
        targetPosition: center,
        facing: Facing.South,
        isSpheroid: true,
        dividedLosPreference: 'left',
      }),
    ).toBe(AerospaceAttackDirection.SIDE_RIGHT);

    // At Facing.South (180°), attacker due North (0, -1) has fa = 180° -> SIDE_LEFT.
    expect(
      resolveGroundedDropshipIncomingDirection({
        attackerPosition: { q: 0, r: -1 },
        targetPosition: center,
        facing: Facing.South,
        isSpheroid: true,
        dividedLosPreference: 'right',
      }),
    ).toBe(AerospaceAttackDirection.SIDE_LEFT);
  });
});

describe('resolveGroundedDropshipIncomingDirection — same-hex (Entity.java:13427-13430)', () => {
  it.each([false, true])(
    'returns FRONT when attacker shares center hex (spheroid: %s)',
    (isSpheroid) => {
      const pos = { q: 3, r: -2 };
      expect(
        resolveGroundedDropshipIncomingDirection({
          attackerPosition: pos,
          targetPosition: pos,
          facing: Facing.Southwest,
          isSpheroid,
        }),
      ).toBe(AerospaceAttackDirection.FRONT);
    },
  );
});

describe('resolveSmallCraftHitLocationArc — exhaustive 4x11 SmallCraft.java:487-633 table', () => {
  const expectedFront: ReadonlyArray<readonly [number, AerospaceArc]> = [
    [2, AerospaceArc.NOSE],
    [3, AerospaceArc.NOSE],
    [4, AerospaceArc.RIGHT_SIDE],
    [5, AerospaceArc.RIGHT_SIDE],
    [6, AerospaceArc.NOSE],
    [7, AerospaceArc.NOSE],
    [8, AerospaceArc.NOSE],
    [9, AerospaceArc.LEFT_SIDE],
    [10, AerospaceArc.LEFT_SIDE],
    [11, AerospaceArc.NOSE],
    [12, AerospaceArc.NOSE],
  ];

  const expectedSideLeft: ReadonlyArray<readonly [number, AerospaceArc]> = [
    [2, AerospaceArc.NOSE],
    [3, AerospaceArc.NOSE],
    [4, AerospaceArc.NOSE],
    [5, AerospaceArc.LEFT_SIDE],
    [6, AerospaceArc.LEFT_SIDE],
    [7, AerospaceArc.LEFT_SIDE],
    [8, AerospaceArc.LEFT_SIDE],
    [9, AerospaceArc.LEFT_SIDE],
    [10, AerospaceArc.AFT],
    [11, AerospaceArc.AFT],
    [12, AerospaceArc.AFT],
  ];

  const expectedSideRight: ReadonlyArray<readonly [number, AerospaceArc]> = [
    [2, AerospaceArc.NOSE],
    [3, AerospaceArc.NOSE],
    [4, AerospaceArc.NOSE],
    [5, AerospaceArc.RIGHT_SIDE],
    [6, AerospaceArc.RIGHT_SIDE],
    [7, AerospaceArc.RIGHT_SIDE],
    [8, AerospaceArc.RIGHT_SIDE],
    [9, AerospaceArc.RIGHT_SIDE],
    [10, AerospaceArc.AFT],
    [11, AerospaceArc.AFT],
    [12, AerospaceArc.AFT],
  ];

  const expectedRear: ReadonlyArray<readonly [number, AerospaceArc]> = [
    [2, AerospaceArc.AFT],
    [3, AerospaceArc.AFT],
    [4, AerospaceArc.RIGHT_SIDE],
    [5, AerospaceArc.RIGHT_SIDE],
    [6, AerospaceArc.AFT],
    [7, AerospaceArc.AFT],
    [8, AerospaceArc.AFT],
    [9, AerospaceArc.LEFT_SIDE],
    [10, AerospaceArc.LEFT_SIDE],
    [11, AerospaceArc.AFT],
    [12, AerospaceArc.AFT],
  ];

  for (const [name, direction, expected] of [
    ['FRONT', AerospaceAttackDirection.FRONT, expectedFront],
    ['SIDE_LEFT', AerospaceAttackDirection.SIDE_LEFT, expectedSideLeft],
    ['SIDE_RIGHT', AerospaceAttackDirection.SIDE_RIGHT, expectedSideRight],
    ['REAR', AerospaceAttackDirection.REAR, expectedRear],
  ] as const) {
    it.each(expected)(`${name} roll %i -> %s`, (rollTotal, expectedArc) => {
      expect(resolveSmallCraftHitLocationArc(direction, rollTotal)).toBe(
        expectedArc,
      );
    });
  }
});

describe('rollGroundedDropshipHit — draw order, spheroid 1d6 override, and TAC', () => {
  it('Aerodyne draws exactly 2 dice (even on REAR rolls 3-5) and uses Small Craft arcs', () => {
    // Attacker South of North-facing Aerodyne -> REAR; roll 2+2=4 -> RIGHT_SIDE, no 3rd die!
    const seq = sequenceRoller([2, 2]);
    const hit = rollGroundedDropshipHit({
      attackerPosition: { q: 0, r: 1 },
      targetPosition: { q: 0, r: 0 },
      facing: Facing.North,
      isSpheroid: false,
      d6Roller: seq.roller,
    });

    expect(seq.drawCount()).toBe(2);
    expect(hit).toEqual({
      incomingDirection: AerospaceAttackDirection.REAR,
      direction: AerospaceAttackDirection.REAR,
      arc: AerospaceArc.RIGHT_SIDE,
      roll: { dice: [2, 2], total: 4 },
      spheroidDirectionRoll: undefined,
    });
  });

  it('Spheroid draws 2d6 location FIRST and 1d6 side-override SECOND (SmallCraft.java:425-440)', () => {
    // Attacker NW of North-facing Spheroid -> incoming SIDE_LEFT.
    // Dice [2, 2, 1]:
    //   Correct order (2d6 then 1d6): roll=2+2=4, preroll=1 -> FRONT -> Front(4) = RIGHT_SIDE.
    //   Wrong order   (1d6 then 2d6): preroll=2 (SIDE_LEFT), roll=2+1=3 -> SideLeft(3) = NOSE.
    const seq = sequenceRoller([2, 2, 1]);
    const hit = rollGroundedDropshipHit({
      attackerPosition: { q: -1, r: 0 },
      targetPosition: { q: 0, r: 0 },
      facing: Facing.North,
      isSpheroid: true,
      d6Roller: seq.roller,
    });

    expect(seq.drawCount()).toBe(3);
    expect(hit).toEqual({
      incomingDirection: AerospaceAttackDirection.SIDE_LEFT,
      direction: AerospaceAttackDirection.FRONT,
      arc: AerospaceArc.RIGHT_SIDE,
      roll: { dice: [2, 2], total: 4 },
      spheroidDirectionRoll: 1,
    });
  });

  it('Spheroid 1d6 = 6 redirects to REAR; 2..5 keeps incoming side', () => {
    // Attacker NE of North-facing Spheroid -> incoming SIDE_RIGHT.
    // roll=7; a preroll of 6 -> REAR -> Rear(7) = AFT, 2..5 -> SideRight(7) = RIGHT_SIDE.
    for (const [preroll, direction, arc] of [
      [6, AerospaceAttackDirection.REAR, AerospaceArc.AFT],
      [2, AerospaceAttackDirection.SIDE_RIGHT, AerospaceArc.RIGHT_SIDE],
      [3, AerospaceAttackDirection.SIDE_RIGHT, AerospaceArc.RIGHT_SIDE],
      [4, AerospaceAttackDirection.SIDE_RIGHT, AerospaceArc.RIGHT_SIDE],
      [5, AerospaceAttackDirection.SIDE_RIGHT, AerospaceArc.RIGHT_SIDE],
    ] as const) {
      const seq = sequenceRoller([3, 4, preroll]);
      const hit = rollGroundedDropshipHit({
        attackerPosition: { q: 1, r: -1 },
        targetPosition: { q: 0, r: 0 },
        facing: Facing.North,
        isSpheroid: true,
        d6Roller: seq.roller,
      });
      expect(seq.drawCount()).toBe(3);
      expect(hit.incomingDirection).toBe(AerospaceAttackDirection.SIDE_RIGHT);
      expect(hit.direction).toBe(direction);
      expect(hit.arc).toBe(arc);
      expect(hit.spheroidDirectionRoll).toBe(preroll);
    }
  });
});

describe('groundedDropshipHit — input validation (no invented defaults)', () => {
  it('rejects missing d6Roller, missing isSpheroid, bad facing, bad coords, bad preference, and bad dice', () => {
    const north = {
      attackerPosition: { q: 0, r: -1 },
      targetPosition: { q: 0, r: 0 },
      facing: Facing.North,
      isSpheroid: false,
    };

    expect(() =>
      rollGroundedDropshipHit({
        ...north,
        d6Roller: undefined as unknown as () => number,
      }),
    ).toThrow(TypeError);

    expect(() =>
      resolveGroundedDropshipIncomingDirection({
        ...north,
        isSpheroid: undefined as unknown as boolean,
      }),
    ).toThrow(TypeError);

    expect(() =>
      resolveGroundedDropshipIncomingDirection({
        ...north,
        facing: 6 as Facing,
      }),
    ).toThrow(RangeError);

    expect(() =>
      resolveGroundedDropshipIncomingDirection({
        ...north,
        attackerPosition: { q: 0.5, r: -1 },
      }),
    ).toThrow(RangeError);

    expect(() =>
      resolveGroundedDropshipIncomingDirection({
        ...north,
        dividedLosPreference: 'invalid' as GroundedDropshipDividedLosPreference,
      }),
    ).toThrow(RangeError);

    expect(() =>
      rollGroundedDropshipHit({
        ...north,
        d6Roller: sequenceRoller([0, 4]).roller,
      }),
    ).toThrow(RangeError);

    expect(() =>
      rollGroundedDropshipHit({
        ...north,
        isSpheroid: true,
        d6Roller: sequenceRoller([3, 4, 7]).roller,
      }),
    ).toThrow(RangeError);

    expect(() =>
      resolveSmallCraftHitLocationArc(AerospaceAttackDirection.FRONT, 1),
    ).toThrow(RangeError);
    expect(() =>
      resolveSmallCraftHitLocationArc(AerospaceAttackDirection.FRONT, 13),
    ).toThrow(RangeError);
  });
});

describe('aerospaceResolveDamage — a grounded DropShip hit', () => {
  it('halves what passes the armor and destroys the ship at SI 0', () => {
    // Armor 5, SI 2, incoming 25 damage -> 5 armor absorbed, 20 excess -> 10 off the SI -> destroyed,
    // so no critical is rolled.
    const state = createAerospaceCombatState({
      maxSI: 2,
      armorByArc: { nose: 100, leftSide: 5, rightSide: 80, aft: 60 },
      heatSinks: 20,
      fuelPoints: 400,
      safeThrust: 3,
      maxThrust: 5,
      altitude: 0,
      airborneState: 'grounded',
    });
    const result = aerospaceResolveDamage({
      unitId: 'ds-1',
      state,
      arc: AerospaceArc.LEFT_SIDE,
      damage: 25,
      location: { direction: AerospaceAttackDirection.SIDE_LEFT, total: 7 },
      // No die may be drawn: the empty roller throws on the first.
      diceRoller: sequenceRoller([]).roller,
    });

    expect(result.armorAbsorbed).toBe(5);
    expect(result.siLost).toBe(10);
    expect(result.state.armorByArc.leftSide).toBe(0);
    expect(result.state.currentSI).toBe(0);
    expect(result.destroyedThisHit).toBe(true);
    expect(result.state.destroyed).toBe(true);
    expect(
      result.events.some((e) => e.type === AerospaceEventType.CONTROL_ROLL),
    ).toBe(false);
    expect(
      result.events.some((e) => e.type === AerospaceEventType.UNIT_DESTROYED),
    ).toBe(true);
  });
});
