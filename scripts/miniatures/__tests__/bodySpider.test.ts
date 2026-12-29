/** @spec docs/miniature-weapon-mounts.md */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { areaOf, bounds, check } from '../bodies/measure';
import { add, areaVector, cross, mul, unit, type Vec3 } from '../bodies/mesh';
import { spider } from '../bodies/spider';
import { encodeStl, readTriangles } from '../bodies/stlFile';
import { doubledFaces, partExtent, partHits } from './bodySurface.test-support';

const parts = spider();
const extent = partExtent(parts);
const mesh = parts.flatMap(({ mesh }) => mesh);
const pinned =
  'e7f3df3276d687b8267db12f467b39cc1b9e3ce45553608d863cb96ad59dbbdf';

const NAMES = {
  'ct-':
    'frame-waist frame-pelvis shield shield-edge tail-rim frame-tail tail ' +
    'frame-breast web-3 wall-3 web-7 wall-7 belly frame-intake louvres ' +
    'socket-rim socket collar frame-pack spine',
  'hd-':
    'crown crest cross-band casque brow-rim glass-visor sill mask chin ' +
    'glass-mouth cheek-r temple-r cheek-l temple-l',
  arm:
    'shoulder frame-lamp glass-lamp frame-upper upper-sleeve frame-elbow ' +
    'frame-forearm guard frame-catch clasp bracer hand-frame-wrist ' +
    'hand-palm hand-knuckle-plate hand-finger0c hand-finger1a ' +
    'hand-finger1b hand-finger1c hand-finger2a hand-finger2b ' +
    'hand-finger2c hand-finger3a hand-finger3b hand-finger3c hand-thumb-a ' +
    'hand-thumb-b',
  leg:
    'frame-hip frame-thigh inner-thigh frame-thigh-liner scale-0 scale-1 ' +
    'scale-2 scale-3 band-back thigh frame-roundel roundel frame-slot ' +
    'frame-access access knee-skirt frame-knee frame-hinge cap pivot--1 ' +
    'pivot-1 calf calf-rim frame-calf-bed calf-panel cuff frame-ankle ' +
    'heel spur instep toe--1-root toe--1-end toe-1-root toe-1-end',
  back:
    'drum frame-drum vanes frame-pack-bed frame-pack-ribs bezel ' +
    'frame-tower-recess tower-panel tower tip wing frame-wing-joint ' +
    'wing-tip frame-jet-top frame-jet-top-glass-throat frame-jet-middle ' +
    'frame-jet-middle-glass-throat frame-jet-lower ' +
    'frame-jet-lower-glass-throat frame-jet-waist ' +
    'frame-jet-waist-glass-throat exhaust-cradle',
  'rt-': 'web-4 wall-4 web-5 wall-5 web-6 wall-6-0 wall-6-1',
  'lt-': 'web-1 wall-1 web-2 wall-2 web-8 wall-8-0 wall-8-1',
};
const prefixed = (prefix: string, names: string): string[] =>
  names.split(' ').map((name) => prefix + name);

const middle = (name: string): Vec3 => {
  const { lo, hi } = extent(name);
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
};

describe('Spider body', () => {
  it('has every named part once', () => {
    expect(parts.map(({ name }) => name).sort()).toEqual(
      [
        ...prefixed('ct-', NAMES['ct-']),
        ...prefixed('hd-', NAMES['hd-']),
        ...['ra-', 'la-'].flatMap((side) => prefixed(side, NAMES.arm)),
        ...['rl-', 'll-'].flatMap((side) => prefixed(side, NAMES.leg)),
        ...['rt-', 'lt-'].flatMap((side) => prefixed(side, NAMES.back)),
        ...prefixed('rt-', NAMES['rt-']),
        ...prefixed('lt-', NAMES['lt-']),
      ].sort(),
    );
  });

  it('keeps right-hand parts at +X and left-hand parts at -X', () => {
    const sided = parts.flatMap(({ name }) => {
      if (/^r[alt]-|^hd-.*-r$/.test(name)) return [{ name, side: 1 }];
      return /^l[alt]-|^hd-.*-l$/.test(name) ? [{ name, side: -1 }] : [];
    });
    expect(sided.length).toBeGreaterThan(170);
    expect(
      sided.filter(({ name, side }) => middle(name)[0] * side <= 0),
    ).toEqual([]);
  });

  it('leaves four down-and-back exhaust paths clear on each side', () => {
    const bells = parts.filter(({ name }) => /frame-jet-[a-z]+$/.test(name));
    for (const side of ['rt-', 'lt-'])
      expect(
        bells.map((p) => p.name).filter((n) => n.startsWith(side)),
      ).toHaveLength(4);
    for (const { name, mesh } of bells) {
      // The lathe starts with the back cap, opposite the outlet.
      const throat = name + '-glass-throat';
      const from = middle(throat);
      const axis = mul(unit(areaVector(mesh[0])), -1);
      expect(axis[1]).toBeLessThan(-0.3);
      expect(axis[2]).toBeLessThan(-0.6);
      const others = parts.filter((p) => p.name !== name && p.name !== throat);
      expect(partHits(others)(from, axis)).toEqual([]);
      if (name.endsWith('-lower')) {
        // A shelf can clip the low edge of the opening while leaving its centre clear.
        const across = cross(axis, [0, 0, 1]);
        const down = unit(cross(axis, across));
        const shelf = others.filter((p) => p.name.endsWith('-cradle'));
        expect(partHits(shelf)(add(from, mul(down, 2.8)), axis)).toEqual([]);
      }
    }
  });

  it('seats the small waist outlets beneath a split cradle', () => {
    for (const side of ['rt-', 'lt-']) {
      const main = extent(side + 'frame-jet-lower');
      const waist = extent(side + 'frame-jet-waist');
      const rim = extent(side + 'exhaust-cradle');
      // A nozzle below the torso bearing would split when the torso turns.
      expect(waist.lo[2]).toBeGreaterThan(55.12);
      expect(
        extent(side + 'frame-jet-waist-glass-throat').lo[2],
      ).toBeGreaterThan(55.12);
      // On the plastic the lowest nozzle is 0.82-0.84 as wide as the next one.
      const width = (waist.hi[0] - waist.lo[0]) / (main.hi[0] - main.lo[0]);
      expect(width).toBeGreaterThan(0.76);
      expect(width).toBeLessThan(0.9);
      expect(rim.lo[0] * rim.hi[0]).toBeGreaterThan(0);
      expect(rim.lo[1]).toBeLessThan(-7);
      const shelf = middle(side + 'exhaust-cradle')[2];
      expect(middle(side + 'frame-jet-waist')[2]).toBeLessThan(shelf);
      expect(shelf).toBeLessThan(middle(side + 'frame-jet-lower')[2]);
    }
  });

  it('flanks the second jet row with swept vanes under the short dorsal caps', () => {
    for (const side of ['rt-', 'lt-']) {
      const high = middle(side + 'frame-jet-top-glass-throat')[2];
      const mid = middle(side + 'frame-jet-middle-glass-throat')[2];
      const low = middle(side + 'frame-jet-lower-glass-throat')[2];
      const fin = middle(side + 'wing-tip')[2];
      expect(fin).toBeLessThan(high - 3);
      expect(fin).toBeGreaterThanOrEqual(mid - 1);
      expect(fin).toBeLessThan(mid + (high - low) * 0.33);
      const tower = extent(side + 'tower');
      expect(tower.hi[2] - high).toBeLessThan(9);
      // The lower dorsal arches bring the upper bells closer to the middle row.
      expect(high - low).toBeCloseTo(17.874, 2);
    }
  });

  it('gives every open face of the back one owner', () => {
    const back = new Set([
      'ct-spine',
      'ct-frame-pack',
      ...['rt-', 'lt-'].flatMap((side) => prefixed(side, NAMES.back)),
    ]);
    expect(doubledFaces(parts, (name) => back.has(name))).toEqual([]);
  });

  it('rests on the flat of every sole', () => {
    const contact = { heel: 93.25, spur: 23.18, root: 26.86, end: 19.39 };
    for (const [end, area] of Object.entries(contact)) {
      const soles = parts.filter(({ name }) =>
        new RegExp(`^[rl]l-(toe-.*-)?${end}$`).test(name),
      );
      expect(soles).toHaveLength(/root|end/.test(end) ? 4 : 2);
      for (const { mesh: sole } of soles)
        expect(
          areaOf(sole.filter((t) => t.every((p) => Math.abs(p[2]) < 1e-6))),
        ).toBeCloseTo(area, 1);
    }
  });

  it('has closed outward shells joined into a single body after STL rounding', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const written = readTriangles(encodeStl(mesh).bytes);
    expect(check(written).open).toBe(0);
    expect(attachedGroups(written)).toHaveLength(1);
  });

  it('stands 100 tall with both heels, spurs and all toe segments grounded', () => {
    expect(bounds(mesh).hi[2]).toBeCloseTo(100, 6);
    const soles = parts.filter(({ name }) =>
      /^(rl|ll)-(heel|spur|toe-)/.test(name),
    );
    expect(soles).toHaveLength(12);
    for (const sole of soles) expect(bounds(sole.mesh).lo[2]).toBeCloseTo(0, 6);
  });

  it('leaves a centred, unarmed socket for the twin lasers', () => {
    const socket = parts.find((p) => p.name === 'ct-socket')!;
    const { lo, hi } = bounds(socket.mesh);
    expect(lo[0] + hi[0]).toBeCloseTo(0, 6);
    expect(hi[1]).toBeGreaterThan(19);
    expect(parts.some((p) => p.name.startsWith('WEAPON-'))).toBe(false);
  });

  it('writes the pinned geometry from the registered builder without a print', () => {
    const dir = mkdtempSync(join(tmpdir(), 'body-'));
    try {
      const file = join(dir, 'Spider.stl');
      expect(JSON.parse(buildBody('spider', file)).sha256).toBe(pinned);
      expect(readFileSync(file).equals(encodeStl(mesh).bytes)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
