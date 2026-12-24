/** Exercise the full build with a made-up print. The artist's STL stays local. */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, buildBody } from '../bodies/build';
import { HEAD_DROP } from '../bodies/galleryCuts';
import { bounds, check } from '../bodies/measure';
import { type Mesh } from '../bodies/mesh';
import { place } from '../bodies/solids';
import { vulcan, VULCAN_PRINT } from '../bodies/vulcan';
import { gridBox, separateWeapons, written } from './bodyShapes.test-support';

// The broad base must not move the fin. The feet set the
// footprint. A crossbar runs through the off-centre fin.
function print(halfWidth: number, offset: number): Mesh {
  return written(
    place(
      [
        ...gridBox([-42, -28, -3], [55, 39, 0], () => 1),
        ...gridBox([-12, -4.5, 89], [12, 3, 92], () => 2),
        ...gridBox([-21, -12, 0], [21, 12, 8], () => 1),
        ...gridBox(
          [-halfWidth + offset, -8, 84],
          [halfWidth + offset, -2, 100],
          () => 4,
        ),
      ],
      { rot: [0, 0, 180], scale: 0.7 },
    ),
  );
}

const parts = vulcan(print(2, 3));
const part = (name: string) => parts.find((p) => p.name === name)!.mesh;

const centre = (name: string, axis: number) => {
  const { lo, hi } = bounds(part(name));
  return (lo[axis] + hi[axis]) / 2;
};

describe('Vulcan body', () => {
  it('requires the pinned download before trying to build', () => {
    expect(BODIES.vulcan.inputs).toEqual([VULCAN_PRINT]);
    expect(() => buildBody('vulcan', 'unused.stl')).toThrow(/VL_-_v1\.STL/);
  });

  it('centres the actual fin and closes its cuts independently of the base', () => {
    const fin = written(part('artist-fin'));
    const crown = (mesh: Mesh) =>
      bounds(mesh.filter((t) => t.every((p) => p[2] > 97)));
    expect(bounds(fin).lo).toEqual([-6, -8, 88]);
    expect(crown(fin).hi).toEqual([2, -2, 100]);
    const wider = vulcan(print(3, -2)).find((p) => p.name === 'artist-fin')!;
    expect(crown(written(wider.mesh)).size[0]).toBe(6);
    expect(check(fin).open).toBe(0);
  });

  it('rejects a print with no figure or no crown', () => {
    expect(() => vulcan([])).toThrow(/no figure/);
    expect(() =>
      vulcan([
        [
          [0, 0, 0],
          [1, 0, 100],
          [0, 1, 0],
        ],
      ]),
    ).toThrow(/no fin/);
  });

  it('leaves a round collar and no chin tab after the head comes off', () => {
    const cut = 85.7 - HEAD_DROP;
    const collar = bounds(part('neck-ring'));
    expect(collar.hi[2]).toBeLessThan(cut);
    expect(collar.hi[2]).toBeGreaterThan(cut - 0.2);
    expect(collar.size[0]).toBeCloseTo(collar.size[1]);
    expect(collar.size[0]).toBeGreaterThan(10);
    expect(bounds(part('chin')).lo[2]).toBeGreaterThan(cut);
  });

  it('drops the yoke from a level inner deck to each shoulder', () => {
    for (const side of ['left', 'right']) {
      const wing = part('wing-' + side);
      const deck = bounds(wing).hi[2];
      const end = wing.flat().filter(([x]) => Math.abs(x) > 18);
      expect(end.length).toBeGreaterThan(0);
      expect(Math.max(...end.map((p) => p[2]))).toBeLessThanOrEqual(deck - 4);
      expect(bounds(part('wing-top-' + side)).hi[2]).toBeGreaterThan(deck);
    }
  });

  it('aligns the elbows with the shoulder axle and the wrist sockets', () => {
    for (const side of ['left', 'right']) {
      const elbow = 'elbow-' + side;
      expect(centre(elbow, 1)).toBeCloseTo(
        centre('shoulder-socket-' + side, 1),
      );
      expect(centre(elbow, 0)).toBeCloseTo(centre('wrist-' + side, 0));
      expect(centre(elbow, 2)).toBeCloseTo(centre('wrist-' + side, 2));
    }
  });

  it('plants the feet wider than the knees with equal strides about the hip line', () => {
    for (const side of ['left', 'right']) {
      const width = (joint: string) => Math.abs(centre(joint + '-' + side, 0));
      expect(width('ankle')).toBeGreaterThan(width('knee'));
      expect(width('knee')).toBeGreaterThan(width('hip-ball'));
    }
    expect(centre('ankle-right', 1) + centre('ankle-left', 1)).toBeCloseTo(0);
    expect(centre('ankle-right', 1) - centre('ankle-left', 1)).toBeCloseTo(8);
  });

  it('keeps every shell closed through the STL round trip and all parts connected', () => {
    const mesh = written(parts.flatMap((p) => p.mesh));
    expect(brokenParts(parts)).toEqual([]);
    expect(check(mesh).open).toBe(0);
    expect(attachedGroups(mesh)).toHaveLength(1);
    expect(bounds(mesh).lo[2]).toBe(0);
    expect(bounds(mesh).hi[2]).toBe(100);
  });

  it('keeps the four printed guns removable on their own', () => {
    expect(separateWeapons(parts)).toEqual([
      'WEAPON-autocannon',
      'WEAPON-flamer',
      'WEAPON-laser',
      'WEAPON-machine-gun',
    ]);
  });
});
