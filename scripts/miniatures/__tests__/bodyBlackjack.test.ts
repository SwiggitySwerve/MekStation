import { blackjack, BLACKJACK_KITS } from '../bodies/blackjack';
import {
  BODIES,
  brokenParts,
  joinedWeapons,
  repeatedParts,
} from '../bodies/build';
import { bounds } from '../bodies/measure';
import { box } from '../bodies/shapes';
import { place } from '../bodies/solids';
import { separateWeapons } from './bodyShapes.test-support';

it('registers each Blackjack kit with three pinned source parts', () => {
  expect(Object.keys(BLACKJACK_KITS).sort()).toEqual([
    'bj-1',
    'bj-1db',
    'bj-1dc',
    'bj-1x',
    'bj-2',
    'bj-2r',
    'bj-3',
    'bj-4',
    'bj-5',
  ]);
  for (const key of Object.keys(BLACKJACK_KITS)) {
    const { inputs } = BODIES['blackjack-' + key];
    expect(inputs).toHaveLength(3);
    for (const input of inputs!) expect(input.sha256).toMatch(/^[a-f0-9]{64}$/);
  }
});

it('follows the axes of the two guns on each arm and keeps the raised armour solid', () => {
  const arm = [
    ...box(9, 13, -5, 4.35, 29, 37),
    ...box(10, 12, 3, 13, 33, 35),
    ...box(10, 11, 3, 7, 30, 31),
  ];
  const torso = [
    ...box(-8, 8, -5, 3, 26, 36),
    ...box(-10, 10, -3, 0, 32, 35),
    ...box(-3, 3, -3, 3, 34, 41),
    ...box(3.5, 4.5, 2, 6, 29, 30),
    ...box(-4.5, -3.5, 2, 6, 29, 30),
  ];
  const legs = [
    ...box(-8, 8, -2, 2, 19, 22),
    ...box(-3, 3, -2, 2, 20, 27),
    ...box(5, 8, -2, 3, 0, 20),
    ...box(-8, -5, -2, 3, 0, 20),
  ];
  const print = (mesh: typeof arm) => place(mesh, { scale: [-1, -1, 1] });
  const parts = blackjack('bj-1', print(torso), print(arm), print(legs));
  expect(brokenParts(parts)).toEqual([]);
  expect(repeatedParts(parts)).toEqual([]);
  expect(joinedWeapons(parts)).toEqual([]);
  expect(separateWeapons(parts)).toHaveLength(6);
  const size = bounds(parts.flatMap((p) => p.mesh));
  expect(size.hi[2]).toBeCloseTo(100);
  expect(size.lo[2]).toBeCloseTo(0);
  const centre = (name: string) => {
    const { lo, hi } = bounds(parts.find((p) => p.name === name)!.mesh);
    return (lo[0] + hi[0]) / 2;
  };
  expect(
    centre('WEAPON-upper-right') / centre('WEAPON-lower-right'),
  ).toBeCloseTo(11 / 10.5, 4);
  expect(centre('WEAPON-upper-right')).toBeCloseTo(
    -centre('WEAPON-upper-left'),
  );
});
