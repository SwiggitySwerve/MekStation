import type {
  IMiniatureMount,
  IMountStyle,
  VoxelDetail,
} from '@/components/gameplay/miniatureWorkshop/loadout/types';

/**
 * A miniature is built from stations, turned fittings and struck plates.
 * Authored dimensions are hundredths of overall height. +X is the machine's
 * right, +Y is forward, +Z is up. Both sides share the same dies.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  MechPartMaterial as M,
  MechPartGroup as G,
  type IPartTilt,
} from '@/components/gameplay/tabletop/mechKitParts';
import {
  normalize,
  orient,
} from '@/components/gameplay/tabletop/mechMeshGround';

import type { IAuthoredPart } from './surface';

import {
  add,
  cross,
  fillet,
  mul,
  roundedProfile,
  skin,
  sub,
  type Loop,
  type P,
  type Station,
  type XY,
} from './mesh';

export { M, G };
export { UNIT, add, sub, mul } from './mesh';
export type { P, XY, Station } from './mesh';
type Portion = readonly [at: number, radius: number];
type Map3 = (p: P) => P;
interface IFitting {
  mount: IMiniatureMount;
  style: IMountStyle;
}
const plain = {
  id: 'axes',
  material: M.Frame,
  group: G.Lower,
  center: [0, 0, 0] as P,
  size: [1, 1, 1] as P,
  bevel: 0,
};

export class Sculpt {
  constructor(
    readonly parts: IAuthoredPart[],
    readonly detail: VoxelDetail,
    readonly group: G = G.Upper,
    readonly prefix = '',
    private readonly transform: Map3 = (p) => p,
    private readonly flipped = false,
    private readonly fitting?: IFitting,
  ) {}
  get close(): boolean {
    return this.detail === 4;
  }
  get fine(): boolean {
    return this.detail !== 1;
  }
  frame(
    name: string,
    origin: P = [0, 0, 0],
    tilt: IPartTilt = {},
    side: 1 | -1 = 1,
  ): Sculpt {
    const axes = { ...plain, ...tilt };
    const map = (p: P) =>
      this.transform(add(origin, orient([side * p[0], p[1], p[2]], axes)));
    return this.child(name, map, side < 0);
  }
  child(name: string, map: Map3, mirror = false): Sculpt {
    return new Sculpt(
      this.parts,
      this.detail,
      this.group,
      this.prefix + name + '/',
      map,
      this.flipped !== mirror,
      this.fitting,
    );
  }
  map(name: string, map: Map3, mirror = false): Sculpt {
    return this.child(name, (p) => this.transform(map(p)), mirror);
  }
  point(p: P): P {
    return this.transform(p);
  }
  mount(mount: IMiniatureMount, style: IMountStyle): Sculpt {
    return new Sculpt(
      this.parts,
      this.detail,
      this.group,
      'fit/' + mount.instanceId + '/',
      this.transform,
      this.flipped,
      { mount, style },
    );
  }
  /** Rings are CCW in XY and progress up the third axis. */
  loft(name: string, material: M, rows: readonly Loop[], flip = false): void {
    const id = this.prefix + name;
    const data = skin(
      rows.map((r) => r.map(this.transform)),
      this.flipped !== flip,
      id,
    );
    this.parts.push({
      id,
      group: this.group,
      material,
      bevel: 0,
      ...data,
      ...this.fitting,
    });
  }
  shell(
    name: string,
    material: M,
    stations: readonly Station[],
    arcs?: number,
  ): void {
    const ellipse = stations.every((r) => r[5] === 1);
    const steps =
      arcs ??
      (ellipse
        ? this.close
          ? 8
          : this.fine
            ? 5
            : 3
        : this.close
          ? 4
          : this.fine
            ? 2
            : 1);
    this.loft(
      name,
      material,
      stations.map((st) => roundedProfile(st, steps, ellipse)),
    );
  }
  block(
    name: string,
    material: M,
    c: P,
    size: P,
    edge = 0.25,
    round = 0.3,
  ): void {
    const [x, y, z] = c,
      [w, d, h] = size;
    const b = Math.min(edge, h * 0.38, w * 0.32, d * 0.32);
    this.shell(name, material, [
      [z - h / 2, x, y, w - 1.65 * b, d - 1.65 * b, round],
      [z - h / 2 + b, x, y, w, d, round],
      [z + h / 2 - b, x, y, w, d, round],
      [z + h / 2, x, y, w - 1.65 * b, d - 1.65 * b, round],
    ]);
  }
  /** A die struck towards ±Y. Rake lets the plate follow a sloped backing.
   * Positive rakeX shifts the outside end forward, rakeZ the upper end. */
  panel(
    name: string,
    material: M,
    outline: readonly XY[],
    back: number,
    front: number,
    edge = 0.24,
    radius = 0.34,
    rakeX = 0,
    rakeZ = 0,
  ): void {
    const vertices = fillet(outline, radius, this.close ? 3 : 1);
    const cx = outline.reduce((a, p) => a + p[0], 0) / outline.length;
    const cz = outline.reduce((a, p) => a + p[1], 0) / outline.length;
    const w = Math.max(...outline.map((p) => Math.abs(p[0] - cx)));
    const h = Math.max(...outline.map((p) => Math.abs(p[1] - cz)));
    const dir = Math.sign(front - back);
    const b = Math.min(edge, Math.abs(front - back) * 0.4, w * 0.45, h * 0.45);
    const row = (y: number, inset: number): P[] =>
      vertices.map(([x, z]) => {
        const u = (x - cx) * (1 - inset / w),
          v = (z - cz) * (1 - inset / h);
        return [cx + u, y + u * rakeX + v * rakeZ, cz + v];
      });
    const rows =
      b === 0
        ? [row(back, 0), row(front, 0)]
        : [
            row(back, b),
            row(back + dir * b, 0),
            row(front - dir * b, 0),
            row(front, b),
          ];
    this.loft(name, material, rows, dir > 0);
  }
  /** An arbitrary axis of revolution. A returning profile makes a real bore. */
  lathe(
    name: string,
    material: M,
    from: P,
    to: P,
    profile: readonly Portion[],
    segments?: number,
  ): void {
    const axis = sub(to, from),
      dir = normalize(axis);
    const ex = normalize(
        cross(Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0], dir),
      ),
      ey = cross(dir, ex);
    const count = segments ?? (this.close ? 24 : this.fine ? 16 : 10);
    const circle = Array.from({ length: count }, (_, j) =>
      add(
        mul(ex, Math.cos((j * Math.PI * 2) / count)),
        mul(ey, Math.sin((j * Math.PI * 2) / count)),
      ),
    );
    this.loft(
      name,
      material,
      profile.map(([t, r]) => {
        const center = add(from, mul(axis, t));
        return circle.map((p) => add(center, mul(p, r)));
      }),
    );
  }
  rod(
    name: string,
    material: M,
    from: P,
    to: P,
    r: number,
    bevel = 0.12,
    n?: number,
  ): void {
    const b = Math.min(0.33, bevel / Math.hypot(...sub(to, from)));
    const lip = r - Math.min(bevel, r * 0.28);
    this.lathe(
      name,
      material,
      from,
      to,
      [
        [0, lip],
        [b, r],
        [1 - b, r],
        [1, lip],
      ],
      n,
    );
  }
  /** Rectangular rail placed along a spatial chord. */
  rail(
    name: string,
    material: M,
    a: P,
    b: P,
    w: number,
    d: number,
    edge = 0.14,
    normal: P = [0, 1, 0],
  ): void {
    const v = sub(b, a),
      z = normalize(v),
      x = normalize(cross(normal, z)),
      y = cross(z, x);
    const o = mul(add(a, b), 0.5);
    const frame = this.map(name, ([u, t, h]) =>
      add(add(o, mul(z, h)), add(mul(x, u), mul(y, t))),
    );
    frame.block(
      'land',
      material,
      [0, 0, 0],
      [w, d, Math.hypot(...v)],
      edge,
      0.36,
    );
  }
}
