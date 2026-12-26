/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { bounds } from '../bodies/measure';
import { rifleman } from '../bodies/rifleman';
import { encodeStl, readTriangles } from '../bodies/stlFile';
import { doubledFaces, partHits } from './bodySurface.test-support';

const parts = rifleman();
const geometry = (name: string) => parts.find((p) => p.name === name)!.mesh;
const mesh = parts.flatMap((p) => p.mesh);
const centerX = (name: string) => {
  const { lo, hi } = bounds(geometry(name));
  return (lo[0] + hi[0]) / 2;
};

describe('Rifleman body', () => {
  it('registers a body with separate named sections and no integral guns', () => {
    expect(BODIES.rifleman?.make).toBeDefined();
    expect(new Set(parts.map((p) => p.name)).size).toBe(parts.length);
    expect([...new Set(parts.map((p) => p.name.split('-')[0]))].sort()).toEqual(
      ['ct', 'hd', 'la', 'll', 'lt', 'ra', 'rl', 'rt'],
    );
  });
  it('writes one connected assembly of closed outward shells', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const stl = encodeStl(mesh);
    expect(stl.sha256).toBe(
      'e18d0fccefa06b5236deeb07b2d0d234eef0faede26597342a845cd1235bc467',
    );
    const written = readTriangles(stl.bytes);
    expect(bounds(written).lo[2]).toBe(0);
    expect(bounds(written).hi[2]).toBe(100);
    expect(attachedGroups(written).length).toBe(1);
  });
  it.each([
    ['ct-clasp--1', 'ct-clasp-1'],
    ['ll-frame-hip', 'rl-frame-hip'],
  ])('faces the hips forward, from %s to %s', (left, right) => {
    const [from, to] = [left, right].map((name) => {
      const { lo, hi } = bounds(geometry(name));
      return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
    });
    const turn = Math.atan2(to[1] - from[1], to[0] - from[0]);
    expect(Math.abs((turn * 180) / Math.PI)).toBeLessThanOrEqual(10);
  });
  it('braces both legs side by side with level soles', () => {
    const span = centerX('rl-frame-knee') - centerX('ll-frame-knee');
    expect(span).toBeGreaterThanOrEqual(23);
    expect(span).toBeLessThanOrEqual(25);
    const lead =
      bounds(geometry('rl-heel')).lo[1] - bounds(geometry('ll-heel')).lo[1];
    expect(lead).toBeGreaterThan(10);
    expect(lead).toBeLessThan(13);
    for (const leg of ['ll', 'rl']) {
      const side = leg === 'rl' ? 1 : -1;
      for (const end of ['left-toe', 'right-toe', 'heel']) {
        const foot = bounds(geometry(leg + '-' + end));
        expect(foot.lo[2]).toBeCloseTo(0, 6);
        expect(Math.min(side * foot.lo[0], side * foot.hi[0])).toBeGreaterThan(
          0,
        );
      }
    }
  });
  it.each(['ra', 'la'])(
    'leaves a vertical face ahead of the chest for both guns on %s',
    (arm) => {
      const top = geometry(arm + '-upper-cradle');
      const bottom = geometry(arm + '-lower-cradle');
      expect(bounds(top).lo[2]).toBeGreaterThan(bounds(bottom).hi[2]);
      for (const cradle of [top, bottom]) {
        const y = bounds(cradle).hi[1];
        const front = cradle.filter((t) =>
          t.every((p) => Math.abs(p[1] - y) < 1e-5),
        );
        expect(y).toBeGreaterThan(bounds(geometry('rt-chest')).hi[1] + 6);
        expect(y).toBeCloseTo(bounds(top).hi[1], 5);
        expect(front.length).toBeGreaterThan(0);
        expect(bounds(front).size[2]).toBeGreaterThan(6);
        expect(bounds(front).size[0]).toBeGreaterThan(7);
      }
    },
  );
  it.each(['ra', 'la'])(
    'has a short recess in the upper half of the %s receiver, between two cheeks',
    (arm) => {
      const outer = partHits(parts.filter((p) => p.name.startsWith(arm + '-')));
      const sign = arm === 'ra' ? 1 : -1;
      const depth = (y: number, z: number) =>
        outer([sign * 45, y, z], [-sign, 0, 0])[0].far;
      // On the plastic the opening is 0.16-0.20 of the receiver's length.
      const cheek = Math.max(depth(-7, 77), depth(7, 77));
      for (const y of [-2, 0, 2]) {
        expect(depth(y, 77)).toBeGreaterThan(cheek + 1.25);
        expect(depth(y, 77)).toBeGreaterThan(depth(y, 81) + 1);
      }
      const lock = bounds(geometry(arm + '-rear-lock'));
      const nose = bounds(geometry(arm + '-web'));
      expect(lock.hi[2] + lock.lo[2]).toBeLessThan(nose.hi[2] + nose.lo[2] - 4);
    },
  );
  it.each(['ra', 'la'])(
    'has a compact %s receiver, sloping cheeks and an inset rear door',
    (arm) => {
      const full = parts.filter((p) => p.name.startsWith(arm + '-'));
      const length = bounds(full.flatMap((p) => p.mesh)).size[1];
      expect(length).toBeLessThan(36);
      const ray = partHits(full);
      const sign = arm === 'ra' ? 1 : -1;
      const depth = (y: number, z: number) =>
        ray([sign * 45, y, z], [-sign, 0, 0])[0].far;
      for (const y of [-6.5, 11]) {
        expect(depth(y, 78.4)).toBeGreaterThan(depth(y, 72.5) + 1);
      }
      const rear = (x: number, z: number) =>
        ray([sign * (29.4 + x), -30, z], [0, 1, 0])[0].far;
      const panel = rear(0, 73);
      expect(panel).toBeGreaterThan(rear(0, 78) + 0.65);
      for (const x of [-3.5, 3.5])
        expect(panel).toBeGreaterThan(rear(x, 73) + 0.65);
      const roof = bounds(geometry(arm + '-sight')).hi[2];
      expect(roof).toBeGreaterThan(
        bounds(geometry(arm + '-upper-cradle')).hi[2] + 2.3,
      );
    },
  );
  it('gives every open face of the arms one owner', () => {
    expect(doubledFaces(parts, (name) => /^[lr]a-/.test(name))).toEqual([]);
  });
  it('keeps the chin port below the window and the ribs proud of the intake floor', () => {
    const window = bounds(geometry('hd-glass'));
    expect(window.size[2]).toBeGreaterThan(14);
    for (const part of ['hd-port', 'hd-frame-port']) {
      const port = bounds(geometry(part));
      expect(port.hi[2]).toBeLessThan(window.lo[2]);
      expect(port.lo[0]).toBeGreaterThan(0);
    }
    for (const side of ['lt-', 'rt-']) {
      for (const row of ['upper', 'lower']) {
        const bed = bounds(geometry(side + 'frame-' + row));
        for (const i of [-1, 0, 1]) {
          const rib = bounds(geometry(side + row + '-rib-' + i));
          expect(rib.lo[1]).toBeLessThan(bed.hi[1]);
          expect(rib.hi[1]).toBeGreaterThan(bed.hi[1] + 1);
        }
      }
    }
  });
});
