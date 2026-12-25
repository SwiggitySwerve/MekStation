import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';

/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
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
} from '../bodies/mesh';
import { encodeStl, readTriangles } from '../bodies/stlFile';
import { valkyrie } from '../bodies/valkyrie';
import { rayHits } from '../gallery/rayHits';

const parts = valkyrie();
const mesh = parts.flatMap((p) => p.mesh);
const matching = (pattern: RegExp) => parts.filter((p) => pattern.test(p.name));
const named = (name: string): IPart => {
  const part = parts.find((p) => p.name === name);
  if (!part) throw Error('Missing part ' + name);
  return part;
};

describe('Valkyrie body', () => {
  it('round trips one connected, outward-facing body with no doubled faces', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const written = readTriangles(encodeStl(mesh).bytes);
    expect(check(written).open).toBe(0);
    expect(attachedGroups(written)).toHaveLength(1);
  });
  it('plants both heels and toes with the left foot in front', () => {
    expect(bounds(mesh).hi[2]).toBeCloseTo(100, 6);
    expect(bounds(mesh).lo[2]).toBeCloseTo(0, 6);
    for (const leg of ['ll', 'rl'])
      for (const part of ['heel', 'toe'])
        expect(bounds(named(leg + '-' + part).mesh).lo[2]).toBeCloseTo(0, 6);
    expect(bounds(named('ll-heel').mesh).lo[1]).toBeGreaterThan(
      bounds(named('rl-toe').mesh).hi[1],
    );
  });
  it('keeps the three windshields, swept aerials and left fist on their own sections', () => {
    expect(matching(/^hd-.*glass/)).toHaveLength(3);
    for (const side of ['left', 'right']) {
      const fin = bounds(named('hd-fin-' + side).mesh);
      const ear = bounds(named('hd-ear-' + side).mesh);
      expect(fin.lo[1]).toBeLessThan(ear.lo[1]);
      expect(fin.hi[2]).toBeGreaterThan(ear.hi[2]);
    }
    expect(matching(/^la-.*finger/).length).toBeGreaterThanOrEqual(4);
    expect(matching(/^ra-.*finger|^WEAPON-/)).toEqual([]);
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
  it('has one central and four calf outlets with recessed rearward, downward throats', () => {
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
      const [a, b, c] = inside[inside.length - 1];
      const axis = unit(cross(sub(b, a), sub(c, a)));
      expect(axis[1]).toBeLessThan(-0.4);
      expect(axis[2]).toBeLessThan(name.startsWith('ct') ? -0.8 : -0.25);
      const lip = Math.max(...rim.flat().map((p) => dot(p, axis)));
      const floor = Math.max(...inside.flat().map((p) => dot(p, axis)));
      expect(lip - floor).toBeGreaterThan(0.45);
    }
  });
  it('leaves all five jet throats open out to the inside of the rim', () => {
    const blocked: string[] = [];
    for (const { name, mesh: throat } of matching(/frame-throat/)) {
      const [a, b, c] = throat[throat.length - 1];
      const axis = unit(cross(sub(b, a), sub(c, a)));
      const top = dot(a, axis);
      const disk = throat
        .filter((t) => t.every((p) => Math.abs(dot(p, axis) - top) < 1e-6))
        .flat();
      const center = mul(disk.reduce(add), 1 / disk.length);
      const housing = parts
        .filter((p) => p.name !== name && p.name.startsWith(name.slice(0, 3)))
        .flatMap((p) => p.mesh);
      const surface = {
        group: MechPartGroup.Upper,
        material: MechPartMaterial.Armor,
        normals: new Float32Array(),
        ...toIndexed(housing),
      };
      if (
        disk.some((p) => rayHits([surface], lerp(center, p, 0.92), axis).length)
      )
        blocked.push(name);
    }
    expect(blocked).toEqual([]);
  });
  it('reproduces the registered body without any input files', () => {
    expect(BODIES.valkyrie.inputs).toBeUndefined();
    const fresh = BODIES.valkyrie.make(new Map());
    expect(encodeStl(fresh.flatMap((p) => p.mesh)).sha256).toBe(
      '1692bd6028b4c28cda71fde915ec03221eab86d8cdf0aac6095d2daf508f1b3e',
    );
  });
});
