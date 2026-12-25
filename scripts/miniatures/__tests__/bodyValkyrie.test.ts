/** @spec docs/miniature-weapon-mounts.md */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { bounds, check } from '../bodies/measure';
import {
  add,
  cross,
  dot,
  lerp,
  mul,
  sub,
  toIndexed,
  unit,
  type IPart,
  type Mesh,
  type Vec3,
} from '../bodies/mesh';
import { valkyrie } from '../bodies/valkyrie';
import list from '../bodies/valkyrie/parts.json';
import { rayHits } from '../gallery/rayHits';
import { describeBody } from './bodyFiles.test-support';

const names = valkyrie.parts.map(([name]) => name);
const painted = (material: M) =>
  names.filter((name) => valkyrie.finish(name).material === material);

describe('Valkyrie parts', () => {
  it('has five panes, a full left hand, no right hand and no weapon', () => {
    expect(painted(M.Eye)).toHaveLength(5);
    expect(names.filter((name) => /^la-finger-\d$/.test(name))).toHaveLength(4);
    expect(names).toEqual(expect.arrayContaining(['la-palm', 'la-thumb']));
    expect(
      names.filter((name) => /^ra-.*(finger|palm|thumb)|weapon/i.test(name)),
    ).toEqual([]);
  });

  it('paints glass, joints, throats and vents, and leaves the plates armor', () => {
    expect(painted(M.Frame)).toEqual(
      expect.arrayContaining([
        'hd-frame-sensor',
        'ct-frame-slots',
        'lt-frame-port',
        'rt-frame-port',
        'ct-frame-throat',
        'll-frame-throat-high',
        'rl-frame-throat-low',
        'll-frame-knee',
        'ra-frame-elbow',
        'la-frame-wrist',
      ]),
    );
    expect(painted(M.Weapon).sort()).toEqual([
      'ct-rim',
      'la-bearing',
      'll-rim-high',
      'll-rim-low',
      'ra-bearing',
      'rl-rim-high',
      'rl-rim-low',
    ]);
    expect(painted(M.Armor)).toEqual(
      expect.arrayContaining([
        'hd-mask',
        'lt-breast',
        'ra-cuff',
        'ct-vent',
        'la-palm',
        'll-toe-cap',
      ]),
    );
  });

  it('turns the torso on the waist and leaves the groin with the legs', () => {
    const lower = names.filter(
      (name) => valkyrie.finish(name).group === G.Lower,
    );
    expect(lower.filter((name) => !/^[lr]l-/.test(name)).sort()).toEqual([
      'ct-apron',
      'ct-apron-back',
      'ct-apron-core',
      'ct-apron-low',
      'ct-apron-side',
      'ct-apron-side-low',
      'ct-box-high',
      'ct-frame-waist',
      'ct-frame-waist-rear',
      'ct-frame-waist-step-0',
      'ct-frame-waist-step-1',
      'ct-frame-waist-step-2',
      'ct-knob',
      'ct-tab',
    ]);
  });
});

describeBody('valkyrie', ({ file, parts }) => {
  const mesh = parts.flatMap((p) => p.mesh);
  const matching = (pattern: RegExp) =>
    parts.filter((p) => pattern.test(p.name));
  const named = (name: string): IPart => {
    const part = parts.find((p) => p.name === name);
    if (!part) throw Error('Missing part ' + name);
    return part;
  };
  /** The way out of a jet: most triangles of its short throat are in the two
   * caps, and one of these looks back. */
  const thrust = (throat: Mesh): Vec3 => {
    const normals = throat.map(([a, b, c]) =>
      unit(cross(sub(b, a), sub(c, a))),
    );
    const alike = (n: Vec3) => normals.filter((m) => dot(m, n) > 0.9999).length;
    const most = Math.max(...normals.map(alike));
    return normals.find((n) => n[1] < 0 && alike(n) === most)!;
  };
  const middle = (name: string): Vec3 => {
    const { lo, hi } = bounds(named(name).mesh);
    return lerp(lo, hi, 0.5);
  };

  it('has the same list of parts as the models repository', () => {
    const own = JSON.parse(
      readFileSync(join(dirname(file), 'parts.json'), 'utf8'),
    );
    expect(own).toEqual(list);
  });

  it('is one connected body of closed solids with no doubled faces', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    expect(check(mesh).open).toBe(0);
    expect(attachedGroups(mesh)).toHaveLength(1);
  });

  it('comes back from the body builder with the same bytes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'valkyrie-'));
    try {
      const path = join(dir, 'built.stl');
      buildBody('valkyrie', path, [file], BODIES);
      expect(readFileSync(path).equals(readFileSync(file))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('plants both heels and toes with the left foot in front', () => {
    expect(bounds(mesh).hi[2]).toBeCloseTo(100, 4);
    expect(bounds(mesh).lo[2]).toBeCloseTo(0, 4);
    for (const leg of ['ll', 'rl'])
      for (const part of ['heel', 'toe', 'toe-side', 'toe-cap'])
        expect(bounds(named(leg + '-' + part).mesh).lo[2]).toBeCloseTo(0, 4);
    expect(bounds(named('ll-heel').mesh).lo[1]).toBeGreaterThan(
      bounds(named('rl-toe-cap').mesh).hi[1],
    );
  });

  it('sweeps both aerials up and back from the ears', () => {
    for (const side of [1, 2]) {
      const fin = bounds(named('hd-fin-' + side).mesh);
      const ear = bounds(named('hd-ear-' + side).mesh);
      expect(fin.lo[1]).toBeLessThan(ear.lo[1]);
      expect(fin.hi[2]).toBeGreaterThan(ear.hi[2]);
    }
  });

  it('keeps the sensor, ear discs and aerials clear of every pane', () => {
    const fittings = matching(/^hd-(?:frame-sensor|ear-|fin-)/);
    expect(fittings).toHaveLength(5);
    const crossings = matching(/^hd-glass/).flatMap((pane) =>
      fittings
        .filter((p) => attachedGroups([...pane.mesh, ...p.mesh]).length === 1)
        .map((p) => [pane.name, p.name]),
    );
    expect(crossings).toEqual([]);
  });

  it('has one central and four calf outlets with recessed throats that point back and down', () => {
    const throats = matching(/frame-throat/);
    expect(throats.map((p) => p.name.slice(0, 2)).sort()).toEqual([
      'ct',
      'll',
      'll',
      'rl',
      'rl',
    ]);
    for (const { name, mesh: inside } of throats) {
      const rim = named(name.replace('frame-throat', 'rim')).mesh;
      const axis = thrust(inside);
      expect(axis[1]).toBeLessThan(-0.5);
      // Down the calf: the trailing leg leans, and its jets lean with it.
      const leg = name.slice(0, 2);
      const down: Vec3 = name.startsWith('ct')
        ? [0, 0, -1]
        : unit(sub(middle(leg + '-frame-ankle'), middle(leg + '-frame-knee')));
      expect(dot(axis, down)).toBeGreaterThan(0.2);
      const lip = Math.max(...rim.flat().map((p) => dot(p, axis)));
      const floor = Math.max(...inside.flat().map((p) => dot(p, axis)));
      expect(lip - floor).toBeGreaterThan(0.45);
    }
  });
  it('leaves all five jet throats open out to the inside of the rim', () => {
    const blocked: string[] = [];
    for (const { name, mesh: throat } of matching(/frame-throat/)) {
      const axis = thrust(throat);
      const top = Math.max(...throat.flat().map((p) => dot(p, axis)));
      const disk = throat
        .filter((t) => t.every((p) => Math.abs(dot(p, axis) - top) < 1e-3))
        .flat();
      const center = mul(disk.reduce(add), 1 / disk.length);
      const housing = parts
        .filter((p) => p.name !== name && p.name.startsWith(name.slice(0, 3)))
        .flatMap((p) => p.mesh);
      const surface = {
        group: G.Upper,
        material: M.Armor,
        normals: new Float32Array(),
        ...toIndexed(housing),
      };
      if (
        disk.some((p) => rayHits([surface], lerp(center, p, 0.8), axis).length)
      )
        blocked.push(name);
    }
    expect(blocked).toEqual([]);
  });
});
