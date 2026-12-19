/**
 * The turned-profile vocabulary for machined fittings: stations, rounds,
 * bands, glass, and the barrel, emitter, nozzle and tube profiles that
 * `./machinedSurface` assigns to each fitting solid. Profiles are
 * polylines in the host's normalized (r, y) space.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMechPart } from '../mechKitParts';

export interface IStation {
  readonly r: number;
  readonly y: number;
  /** Split the normal here for a hard machined edge. */
  readonly crease: boolean;
}

export interface IProfile {
  readonly exponent: number;
  readonly stations: readonly IStation[];
  /** Section centre offset, in host half-extents, for off-axis catchlights. */
  readonly cx?: number;
  readonly cz?: number;
}

/** A lens or plug seat: glass radius, seat and apex, in host units. */
export interface ILensSeat {
  readonly radius: number;
  readonly base: number;
  readonly apex: number;
}

/** A gun tube profile and the bore, floor and radius scale it used. */
export interface IGunProfile {
  readonly profile: IProfile;
  readonly bore: number;
  readonly floor: number;
  readonly k: number;
}

const P = (r: number, y: number, crease = false): IStation => ({
  r,
  y,
  crease,
});
const C = (r: number, y: number): IStation => P(r, y, true);
const lathed = (stations: IStation[], exponent = 2): IProfile => ({
  exponent,
  stations,
});

/** Quarter round from (r0,y0) to (r1,y1), bulging outward. */
function round(
  r0: number,
  y0: number,
  r1: number,
  y1: number,
  steps = 3,
): IStation[] {
  const out: IStation[] = [];
  const grow = r1 > r0;
  const cr = grow ? r0 : r1,
    cy = grow ? y1 : y0;
  const ar = Math.abs(r1 - r0),
    ay = Math.abs(y1 - y0),
    dir = Math.sign(y1 - y0);
  for (let i = 1; i <= steps; i++) {
    const t = (i / steps) * (Math.PI / 2);
    out.push(
      grow
        ? P(cr + ar * Math.sin(t), cy - dir * ay * Math.cos(t))
        : P(cr + ar * Math.cos(t), cy + dir * ay * Math.sin(t)),
    );
  }
  return out;
}

/** Raised band with chamfered shoulders: a collar, rib, sleeve or ring. */
function band(
  lo: number,
  hi: number,
  base: number,
  top: number,
  chamfer: number,
): IStation[] {
  const c = Math.min(chamfer, (hi - lo) / 3);
  return [C(base, lo), C(top, lo + c), C(top, hi - c), C(base, hi)];
}

/** Convex glass seated at `base`, rising to `apex` on the axis. */
export function glass(
  radius: number,
  base: number,
  apex: number,
  exponent = 2,
): IProfile {
  const s = [C(0, base), C(radius, base)];
  for (let i = 1; i <= 5; i++) {
    const t = (i / 5) * (Math.PI / 2);
    s.push(P(radius * Math.cos(t), base + (apex - base) * Math.sin(t)));
  }
  return lathed(s, exponent);
}

/** A small bright dome resting on a glass, up and to one side. */
export function catchlight(lens: ILensSeat, cx: number, cz: number): IProfile {
  const rho = Math.min(0.8, Math.hypot(cx, cz) / lens.radius);
  const surface =
    lens.base + (lens.apex - lens.base) * Math.sqrt(1 - rho * rho);
  return { ...glass(0.12, surface - 0.05, surface + 0.05), cx, cz };
}

/** A catchlight on the flat muzzle face between the bore and the lip. */
export const rimGlint = (radius: number): IProfile => ({
  ...glass(0.07, 0.96, 1),
  cx: -radius * 0.6,
  cz: radius * 0.8,
});

/** Rear pole and step onto a barrel of radius `shaft`. */
const breech = (shaft: number, k: number): IStation[] => [
  C(0, -1),
  C(1, -1),
  C(1, -1 + 0.42 * k),
  C(shaft, -1 + 0.5 * k),
];

/**
 * Axial lengths below are in barrel radii; `k` converts a radius to the
 * normalized half-length, so ribs stay narrow on long tubes.
 */
const radiusOver = (part: IMechPart) => part.size[0] / part.size[1];
const fitted = (k: number, need: number) => Math.min(k, 1.9 / need);

/** Gun tube: breech collar, a short pack of narrow ribs, a long taper, a
 * muzzle brake and a deep bore. Returns the bore for the liner. */
export function cannon(
  part: IMechPart,
  ribs: number,
  bore: number,
): IGunProfile {
  const pitch = 0.34,
    start = 0.7,
    brake = 1.15,
    depth = 1.05;
  const k = fitted(radiusOver(part), start + ribs * pitch + 0.15 + brake);
  const s = breech(0.8, k);
  for (let i = 0; i < ribs; i++) {
    const a = -1 + (start + i * pitch) * k;
    s.push(...band(a, a + 0.14 * k, 0.8, 0.93, 0.03 * k));
  }
  s.push(P(0.8, -1 + (start + ribs * pitch + 0.1) * k), P(0.62, 1 - brake * k));
  s.push(
    C(0.62, 1 - brake * k),
    C(0.9, 1 - (brake - 0.08) * k),
    C(0.9, 1 - 0.12 * k),
    C(0.84, 1),
  );
  const floor = 1 - Math.min(1.3, depth * k);
  s.push(C(bore, 1), C(bore, floor), C(0, floor));
  return { profile: lathed(s), bore, floor, k };
}

/** Heavy dark wall inside a bore: a thick inner lip, the wall and the floor. */
export function liner(bore: number, floor: number): IProfile {
  const wall = bore - 0.1,
    base = floor + 0.04;
  return lathed([C(bore, 1), C(wall, 1), C(wall, base), C(0, base)]);
}

/** Laser barrel: breech collar, narrow heat fins, a long taper and a short
 * collar under the lens bezel. */
export function emitterBarrel(part: IMechPart): IProfile {
  // Two fins: three or more at this pitch read as a coil spring.
  const fins = 2,
    need = 0.55 + fins * 0.3 + 0.5 + 0.5;
  const k0 = radiusOver(part);
  const finned = k0 * need <= 1.9;
  const k = finned ? k0 : fitted(k0, 1.4);
  const s = [
    C(0, -1),
    C(0.9, -1),
    C(0.9, -1 + 0.3 * k),
    C(0.78, -1 + 0.38 * k),
  ];
  let at = 0.55;
  if (finned)
    for (let i = 0; i < fins; i++, at += 0.3) {
      const a = -1 + at * k;
      s.push(...band(a, a + 0.1 * k, 0.78, 0.9, 0.02 * k));
    }
  s.push(P(0.78, -1 + (at + 0.05) * k), P(0.62, 1 - 0.45 * k));
  s.push(C(0.62, 1 - 0.42 * k), C(0.84, 1 - 0.34 * k), C(0.84, 1), C(0, 1));
  return lathed(s);
}

/** A smaller lens sunk in a thick bezel. The glass, bezel and catchlight
 * are the lens, facet and highlight solids, all inside the lens box. */
export const LENS: ILensSeat = { radius: 0.5, base: -0.2, apex: 0.45 };
export const lensGlass = (): IProfile =>
  glass(LENS.radius, LENS.base, LENS.apex);
export const bezel = (): IProfile =>
  lathed([
    C(0.55, -1),
    C(0.97, -1),
    P(0.97, 0.62),
    ...round(0.97, 0.62, 0.84, 1),
    C(0.6, 1),
    C(0.6, LENS.base),
    C(LENS.radius, LENS.base),
  ]);

/** Pulse emitter: plain barrel, a raised front bezel and a glass well. */
export function pulseBody(part: IMechPart): {
  readonly profile: IProfile;
  readonly lens: ILensSeat;
} {
  const k = fitted(radiusOver(part), 1.8);
  const lens = { radius: 0.44, base: 1 - 0.8 * k, apex: 1 - 0.3 * k };
  const profile = lathed([
    C(0, -1),
    C(0.84, -1),
    C(0.84, 1 - 0.62 * k),
    C(0.96, 1 - 0.52 * k),
    C(0.96, 1 - 0.08 * k),
    C(0.9, 1),
    C(0.5, 1),
    C(0.5, lens.base),
    C(0, lens.base),
  ]);
  return { profile, lens };
}

/** Field tube with two broad capacitor sleeves (not a coil spring). */
export function sleeves(part: IMechPart): IProfile {
  const k = fitted(radiusOver(part), 1.6);
  return lathed([
    C(0, -1),
    C(0.95, -1),
    C(0.95, -1 + 0.25 * k),
    C(0.66, -1 + 0.32 * k),
    ...band(-0.55, -0.05, 0.66, 0.88, 0.08 * k),
    ...band(0.1, 0.6, 0.66, 0.88, 0.08 * k),
    C(0.66, 1 - 0.3 * k),
    C(0.92, 1 - 0.22 * k),
    C(0.92, 1),
    C(0, 1),
  ]);
}

/** PPC emitter: a rolled lip around a shallow concave dish. */
export const dish = (): IProfile =>
  lathed([
    C(0, -1),
    C(0.92, -1),
    P(0.92, 0.5),
    ...round(0.92, 0.5, 0.8, 1),
    C(0.55, 1),
    P(0.4, 0.92),
    P(0.22, 0.86),
    P(0, 0.84),
  ]);

/** Flamer nozzle: pillowed block with a slot well and a glowing plug. */
export const nozzle = (): IProfile =>
  lathed(
    [
      C(0, -1),
      C(1, -1),
      P(1, 0.45),
      ...round(1, 0.45, 0.86, 1),
      C(0.5, 1),
      C(0.5, -0.1),
      C(0, -0.1),
    ],
    4,
  );
export const PLUG: ILensSeat = { radius: 0.46, base: -0.1, apex: 0.25 };

/** Launch tube mouth: rolled rim and a deep well. */
export const tube = (): IProfile =>
  lathed(
    [
      C(0, -1),
      C(0.92, -1),
      P(0.92, 0.55),
      ...round(0.92, 0.55, 1, 0.8, 2),
      C(0.94, 1),
      C(0.64, 1),
      C(0.64, -0.5),
      C(0, -0.5),
    ],
    2.6,
  );

/** Pillowed housing: squircle section with a rolled front shoulder. */
export const mantlet = (): IProfile =>
  lathed(
    [C(0, -1), C(1, -1), P(1, 0.2), ...round(1, 0.2, 0.7, 1, 4), C(0, 1)],
    4,
  );

/** Thin ring on a muzzle brake (insignia, rotary stud). */
export function brakeRing(k: number, from: number, to: number): IProfile {
  const lo = 1 - from * k,
    hi = 1 - to * k;
  return lathed([
    C(0.9, lo),
    C(0.95, lo + 0.03 * k),
    C(0.95, hi - 0.03 * k),
    C(0.9, hi),
  ]);
}
