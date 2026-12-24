/** Test the kit assembly on two made-up plates, with no gallery installed. */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { bounds, check } from '../bodies/measure';
import { box } from '../bodies/shapes';
import { place } from '../bodies/solids';
import { trebuchet } from '../bodies/trebuchet';
import { separateWeapons, written } from './bodyShapes.test-support';

it('requires both kit plates before building a Trebuchet', () => {
  expect(BODIES.trebuchet.inputs?.map((p) => p.original)).toEqual([
    'Trenchie_5N_torso.stl',
    'Trenchie_LEGS_jj_stand.stl',
  ]);
  expect(() => buildBody('trebuchet', 'unused.stl')).toThrow(
    'missing the input path for Trenchie_5N_torso.stl, Trenchie_LEGS_jj_stand.stl',
  );
});

// Both plates have their origin off the bearing. The missing triangle
// in the lower plate tests the seam repair at STL storage precision.
const plain = [
  ...box(-5, 5, -4, 5, 38, 45),
  ...box(-9, 9, -8, 5, 24, 39),
  ...box(-2, 2, -1, 3, 39, 41),
];
const torso = [...plain, ...box(6, 7, -9, -8, 36, 37, 0.1)];
const legs = [
  ...box(-4, 4, -3, 4, 14, 26).slice(1),
  ...box(-9, -3, -6, 6, 0, 19),
  ...box(3, 9, -6, 6, 0, 19),
];
const parts = trebuchet(torso, legs);
const body = written(parts.flatMap((p) => p.mesh));
it('closes the chest behind its launcher, leaves the stud off and repairs open leg seams', () => {
  expect(brokenParts(parts)).toEqual([]);
  expect(repeatedParts(parts)).toEqual([]);
  expect(check(body).open).toBe(0);
  expect(attachedGroups(body)).toHaveLength(1);
  const back = parts.find((p) => p.name === 'back')!;
  expect(bounds(back.mesh).hi[1]).toBeCloseTo(2.5, 5);
  expect(written(trebuchet(plain, legs).flatMap((p) => p.mesh))).toEqual(body);
});

it('uses the bearing and floor of the two plates, independent of their origin on the bed', () => {
  const shift = (plate: typeof torso) => place(plate, { at: [5, -7, 0] });
  const moved = trebuchet(shift(torso), shift(legs));
  expect(written(moved.flatMap((p) => p.mesh))).toEqual(body);
  expect(bounds(body).lo[2]).toBe(0);
  expect(bounds(body).hi[2]).toBe(100);
});

it('lets both racks and all three lasers lift off independently', () => {
  expect(separateWeapons(parts)).toEqual([
    'WEAPON-arm',
    'WEAPON-chest',
    'WEAPON-inner',
    'WEAPON-left',
    'WEAPON-outer',
  ]);
});
