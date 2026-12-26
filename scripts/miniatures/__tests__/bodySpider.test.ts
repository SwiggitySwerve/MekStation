/** @spec docs/miniature-weapon-mounts.md */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { areaOf, bounds, check } from '../bodies/measure';
import { sub, unit, type Vec3 } from '../bodies/mesh';
import { spider } from '../bodies/spider';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const parts = spider();
const mesh = parts.flatMap(({ mesh }) => mesh);
const pinned =
  '3f9f6a0ac1b52d693d23712ad8a48cb5cb9069c7a559c903779b546b5320fac5';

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
    'frame-jet-lower-glass-throat exhaust-cradle',
  'rt-': 'web-4 wall-4 web-5 wall-5 web-6 wall-6-0 wall-6-1',
  'lt-': 'web-1 wall-1 web-2 wall-2 web-8 wall-8-0 wall-8-1',
};
const prefixed = (prefix: string, names: string): string[] =>
  names.split(' ').map((name) => prefix + name);

const middle = (name: string): Vec3 => {
  const { lo, hi } = bounds(parts.find((p) => p.name === name)!.mesh);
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

  it('points all six jets down and back', () => {
    const bells = parts.filter(({ name }) => /frame-jet-[a-z]+$/.test(name));
    expect(bells).toHaveLength(6);
    for (const { name } of bells) {
      // The glowing throat lies on the outlet side of the bell's middle.
      const [, y, z] = unit(sub(middle(name + '-glass-throat'), middle(name)));
      expect(y).toBeLessThan(-0.3);
      expect(z).toBeLessThan(-0.6);
    }
  });

  it('rests on the flat of every sole', () => {
    const contact = { heel: 81.33, spur: 20.22, root: 23.43, end: 16.91 };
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
