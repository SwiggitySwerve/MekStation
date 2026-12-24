import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createTestAttackerState,
  createTestTargetState,
} from '@/utils/gameplay/__tests__/toHit.test-helpers';
import { calculateToHit } from '@/utils/gameplay/toHit';
import { getRangeBracket } from '@/utils/gameplay/toHit/rangeModifiers';

/** The range modifier of one shot of a platoon, or of a 'Mech for contrast. */
function rangeModifier(
  weaponId: string,
  reach: number,
  range: number,
  unitType: string = UnitType.INFANTRY,
): number | undefined {
  return calculateToHit({
    attacker: createTestAttackerState({ unitType }),
    target: createTestTargetState(),
    rangeBracket: getRangeBracket(range, reach, reach * 2, reach * 3),
    range,
    weaponId,
  }).modifiers.find(({ source }) => source === 'range')?.value;
}

// Compute.java:1767-1838: every step's last hex and the first one past it.
it.each([
  ['a rifle of range 1', 'smg-awa-starling-mk7', 1, [1, 2, 3], [0, 2, 4]],
  [
    'range 4',
    'support-laser-er-is-registry',
    4,
    [4, 5, 6, 7, 8, 9, 10, 11, 12],
    [0, 1, 1, 2, 2, 3, 3, 4, 4],
  ],
  [
    'range 5',
    'sniper-rifle-praetorian-s-3',
    5,
    [5, 6, 7, 8, 10, 11, 12, 13, 15],
    [0, 1, 1, 2, 2, 3, 3, 4, 4],
  ],
  [
    'range 6',
    'sniper-rifle-thors-hammer',
    6,
    [6, 7, 9, 10, 12, 13, 15, 16, 18],
    [0, 1, 1, 2, 2, 4, 4, 5, 5],
  ],
  [
    'range 7',
    'sniper-rifle-yuan-ling',
    7,
    [7, 8, 10, 11, 14, 15, 17, 18, 21],
    [0, 1, 1, 2, 2, 4, 4, 6, 6],
  ],
])('%s follows the range steps', (_name, id, reach, hexes, modifiers) => {
  expect(hexes.map((hex) => rangeModifier(id, reach, hex))).toEqual(modifiers);
});

it('leaves every other unit on the ordinary brackets', () => {
  const id = 'support-laser-er-is-registry';
  expect(
    [4, 5, 9].map((hex) => rangeModifier(id, 4, hex, UnitType.BATTLEMECH)),
  ).toEqual([0, 2, 4]);
});
