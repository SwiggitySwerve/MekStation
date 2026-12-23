/**
 * The search tree over a mesh decides which triangles are compared and in
 * which order. It must stay the tree of the plain three.js version below, box
 * by box and triangle by triangle.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { meshTree } from '../mounts/checks';

type Triangle = readonly number[];
interface IPlain {
  readonly box: readonly number[];
  readonly items?: readonly Triangle[];
  readonly l?: IPlain;
  readonly r?: IPlain;
}

const ends = ({ min, max }: Box3) => [...min.toArray(), ...max.toArray()];

/** The straightforward build, with every box made by three.js. */
function reference(triangles: readonly Triangle[]): IPlain {
  const build = (items: { points: Triangle; box: Box3 }[]): IPlain => {
    const box = new Box3();
    for (const item of items) box.union(item.box);
    if (items.length <= 10)
      return { box: ends(box), items: items.map(({ points }) => points) };
    const size = box.getSize(new Vector3());
    const axis =
      size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z';
    items.sort(
      (a, b) =>
        a.box.min[axis] + a.box.max[axis] - b.box.min[axis] - b.box.max[axis],
    );
    const half = items.length >> 1;
    return {
      box: ends(box),
      l: build(items.slice(0, half)),
      r: build(items.slice(half)),
    };
  };
  return build(
    triangles.map((points) => ({
      points,
      box: new Box3().setFromPoints(
        [0, 3, 6].map((i) => new Vector3().fromArray([...points], i)),
      ),
    })),
  );
}

function plain(node: ReturnType<typeof meshTree>): IPlain {
  return {
    box: ends(node.box),
    ...(node.items
      ? { items: node.items.map((i) => i.pts.flatMap((p) => p.toArray())) }
      : { l: plain(node.l!), r: plain(node.r!) }),
  };
}

const mesh = (triangles: readonly Triangle[]) => [
  {
    positions: triangles.flat(),
    indices: triangles.flatMap((_, i) => [3 * i, 3 * i + 1, 3 * i + 2]),
  },
];

/** Repeatable numbers between -20 and 20. */
function numbers(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return (state / 2147483648) * 40 - 20;
  };
}

const next = numbers(7);
const corner = () => [next(), next(), next()];
const around = (size: number) => {
  const at = corner();
  return [0, 1, 2].flatMap(() => at.map((v) => v + next() * size));
};

const cases: Readonly<Record<string, readonly Triangle[]>> = {
  'an empty mesh': [],
  'a single triangle': [[0, 0, 0, 1, 0, 0, 0, 1, 0]],
  // Every centre is the same, so only the order of the input decides.
  'equal centres': Array.from({ length: 45 }, (_, i) => {
    const r = 1 + ((i * 17) % 45);
    return [-r, -r, -r, r, r, r, r, -r, r];
  }),
  'scattered triangles': Array.from({ length: 700 }, () => around(0.1)),
  'very small triangles': Array.from({ length: 300 }, () => around(1e-7)),
  'triangles without area': Array.from({ length: 300 }, (_, i) => {
    const [a, b] = [corner(), corner()];
    return i % 2 ? [...a, ...a, ...b] : [...a, ...a, ...a];
  }),
  'a flat sheet on an exact grid': Array.from({ length: 256 }, (_, i) => {
    const [x, y] = [i % 16, Math.floor(i / 16)];
    return [x, y, 3, x + 1, y, 3, x, y + 1, 3];
  }),
};

test.each(Object.entries(cases))(
  'builds the same tree for %s',
  (_, triangles) => {
    expect(plain(meshTree(mesh(triangles)))).toEqual(reference(triangles));
  },
);

test('joins several surfaces in their order', () => {
  const [a, b] = [
    cases['scattered triangles'].slice(0, 90),
    cases['equal centres'],
  ];
  expect(plain(meshTree([...mesh(a), ...mesh(b)]))).toEqual(
    reference([...a, ...b]),
  );
});
