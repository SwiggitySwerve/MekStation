/**
 * Machined display surfaces for installed equipment at close range. Each
 * surface replaces the generic loft of one existing fitting solid. Parts,
 * ids, centres, sizes, groups, styles and mounts are never changed, so fit,
 * clearance, occupancy, anchors and selection keep the untouched grid.
 *
 * Muzzle details authored in front of a lens or bore (the relief `facet`,
 * its `highlight` glint, the autocannon `insignia`, the PPC `core` and the
 * rotary `stud`/`pin`) are turned inside their host solid instead: a bezel,
 * a bore liner, a recessed glass or a catchlight on it. Nothing leaves the
 * fitting's original extents or floats past the host's front face.
 *
 * Profiles are polylines in the host's normalized (r, y) space, from the
 * rear (y=-1) to the muzzle (y=+1, away from the fitting's join). A
 * station's section is a superellipse (2 = round, 4 = pillowed block).
 * The board level keeps the loft: fittings are a few pixels there.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IEquippedPart } from '../../miniatureWorkshop/loadout/equippedModel';
import type { IMechPart, IPartMesh } from '../mechKitParts';

import {
  bezel,
  brakeRing,
  cannon,
  catchlight,
  dish,
  emitterBarrel,
  glass,
  LENS,
  lensGlass,
  liner,
  mantlet,
  nozzle,
  PLUG,
  pulseBody,
  rimGlint,
  sleeves,
  tube,
  type IProfile,
  type IStation,
} from './machinedProfiles';

// ---- fitting plans ---------------------------------------------------------

interface ITurn {
  readonly part: IMechPart;
  readonly host: IMechPart;
  readonly profile: IProfile;
}
type Fitting = ReadonlyMap<string, IMechPart>;

function plan(fitting: Fitting, family: string, rating: number): ITurn[] {
  const turns: ITurn[] = [];
  const turn = (
    id: string,
    host: string,
    make: (host: IMechPart) => IProfile,
  ) => {
    const part = fitting.get(id),
      at = fitting.get(host);
    if (part && at) turns.push({ part, host: at, profile: make(at) });
  };
  const own = (id: string, make: (part: IMechPart) => IProfile) =>
    turn(id, id, make);
  switch (family) {
    case 'laser':
    case 'sensor': {
      const lens = fitting.has('lens') ? 'lens' : 'glass';
      own('prism', emitterBarrel);
      own('mantle', mantlet);
      own(lens, lensGlass);
      turn('facet', lens, bezel);
      turn('highlight', lens, () => catchlight(LENS, -0.2, 0.2));
      break;
    }
    case 'pulse': {
      own('pulse', (p) => pulseBody(p).profile);
      turn('facet', 'pulse', (p) => {
        const { lens } = pulseBody(p);
        return glass(lens.radius, lens.base, lens.apex);
      });
      turn('highlight', 'pulse', (p) =>
        catchlight(pulseBody(p).lens, -0.18, 0.18),
      );
      break;
    }
    case 'flamer':
      own('ember', nozzle);
      turn('facet', 'ember', () => glass(PLUG.radius, PLUG.base, PLUG.apex, 4));
      turn('highlight', 'ember', () => catchlight(PLUG, -0.18, 0.18));
      break;
    case 'autocannon': {
      const ribs = rating >= 20 ? 4 : rating >= 10 ? 3 : 2;
      const bore = rating >= 20 ? 0.62 : rating >= 10 ? 0.56 : 0.46;
      const gun = (p: IMechPart) => cannon(p, ribs, bore);
      own('block', mantlet);
      own('spar', (p) => gun(p).profile);
      turn('facet', 'spar', (p) => liner(bore, gun(p).floor));
      turn('insignia', 'spar', (p) => brakeRing(gun(p).k, 0.85, 0.55));
      turn('highlight', 'spar', () => rimGlint(bore + 0.12));
      break;
    }
    case 'ppc':
      own('pod', mantlet);
      own('bridge', sleeves);
      own('crystal', dish);
      turn('core', 'crystal', () => glass(0.2, 0.8, 0.95));
      break;
    case 'rotary':
      own('hub', mantlet);
      own('axle', sleeves);
      for (const side of ['l', 'r']) {
        own('high-' + side, (p) => cannon(p, 1, 0.45).profile);
        own('low-' + side, (p) => cannon(p, 1, 0.42).profile);
        turn('stud-' + side, 'high-' + side, (p) =>
          brakeRing(cannon(p, 1, 0.45).k, 0.8, 0.45),
        );
        turn('pin-' + side, 'high-' + side, () => rimGlint(0.6));
      }
      break;
    case 'missile':
    case 'streak':
    case 'rocket':
      for (const id of fitting.keys()) if (/^tile-\d+$/.test(id)) own(id, tube);
      break;
  }
  return turns;
}

// ---- lathe -----------------------------------------------------------------

interface IRing {
  r: number;
  y: number;
  nr: number;
  ny: number;
}

/** Profile normal in (r, y), outside on the left of the travel direction. */
function segmentNormal(a: IStation, b: IStation): [number, number] {
  const dr = b.r - a.r,
    dy = b.y - a.y,
    l = Math.hypot(dr, dy) || 1;
  return [dy / l, -dr / l];
}

function rings(stations: readonly IStation[]): IRing[] {
  const out: IRing[] = [];
  stations.forEach((s, i) => {
    const prev = i > 0 ? segmentNormal(stations[i - 1]!, s) : undefined;
    const next =
      i < stations.length - 1 ? segmentNormal(s, stations[i + 1]!) : undefined;
    if (prev && next && !s.crease) {
      const nr = prev[0] + next[0],
        ny = prev[1] + next[1],
        l = Math.hypot(nr, ny) || 1;
      out.push({ r: s.r, y: s.y, nr: nr / l, ny: ny / l });
      return;
    }
    if (prev) out.push({ r: s.r, y: s.y, nr: prev[0], ny: prev[1] });
    if (next) out.push({ r: s.r, y: s.y, nr: next[0], ny: next[1] });
  });
  return out;
}

/**
 * Revolve a profile in the host's box and express it in the part's own
 * local frame. A rear mount is a half turn about the vertical (x and y
 * both flip), a proper rotation, so the winding needs no flip.
 */
function lathe(
  { part, host, profile }: ITurn,
  outward: 1 | -1,
  segments: number,
): IPartMesh {
  const X = host.size[0] / 2,
    Y = host.size[1] / 2,
    Z = host.size[2] / 2;
  const ox = host.center[0] - part.center[0];
  const oy = host.center[1] - part.center[1];
  const oz = host.center[2] - part.center[2];
  const cx = profile.cx ?? 0,
    cz = profile.cz ?? 0;
  const list = rings(profile.stations);
  const p = profile.exponent,
    e = 2 / p;
  const section = Array.from({ length: segments }, (_, j) => {
    const t = (j / segments) * 2 * Math.PI,
      c = Math.cos(t),
      s = Math.sin(t);
    const sx = Math.sign(c) * Math.abs(c) ** e,
      sz = Math.sign(s) * Math.abs(s) ** e;
    // Gradient of the degree-one superellipse norm on the unit curve.
    return {
      sx,
      sz,
      gx: Math.sign(sx) * Math.abs(sx) ** (p - 1),
      gz: Math.sign(sz) * Math.abs(sz) ** (p - 1),
    };
  });
  const positions = new Float32Array(3 * list.length * segments);
  const normals = new Float32Array(positions.length);
  let k = 0;
  for (const ring of list) {
    for (const { sx, sz, gx, gz } of section) {
      positions[k] = ox + outward * (ring.r * sx + cx) * X;
      positions[k + 1] = oy + outward * ring.y * Y;
      positions[k + 2] = oz + (ring.r * sz + cz) * Z;
      // Inverse transpose of the box scale keeps normals perpendicular.
      const nx = (outward * ring.nr * gx) / X,
        ny = (outward * ring.ny) / Y,
        nz = (ring.nr * gz) / Z;
      const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
      normals[k] = nx * inv;
      normals[k + 1] = ny * inv;
      normals[k + 2] = nz * inv;
      k += 3;
    }
  }
  const indices = new Uint32Array((list.length - 1) * segments * 6);
  let n = 0;
  // Same convention as the loft: the ground transform reflects model Y.
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i]!,
      b = list[i + 1]!;
    if (a.r === b.r && a.y === b.y) continue;
    for (let j = 0; j < segments; j++) {
      const p0 = i * segments + j,
        p1 = i * segments + ((j + 1) % segments);
      indices.set([p0, p1, p1 + segments, p0, p1 + segments, p0 + segments], n);
      n += 6;
    }
  }
  return { positions, normals, indices: indices.slice(0, n) };
}

// ---- entry point -----------------------------------------------------------

const untilted = (part: IMechPart) => !part.pitch && !part.roll && !part.yaw;

function fittings(
  parts: readonly IMechPart[],
): Map<string, Map<string, IMechPart>> {
  const out = new Map<string, Map<string, IMechPart>>();
  for (const part of parts) {
    if (part.skin || !part.id.startsWith('fit/')) continue;
    const cut = part.id.lastIndexOf('/');
    const instance = part.id.slice(4, cut);
    let fitting = out.get(instance);
    if (!fitting) out.set(instance, (fitting = new Map()));
    fitting.set(part.id.slice(cut + 1), part);
  }
  return out;
}

const cache = new WeakMap<IMechPart, ReadonlyMap<IMechPart, IPartMesh>>();
const NONE: ReadonlyMap<IMechPart, IPartMesh> = new Map();

function machineFitting(fitting: Fitting): ReadonlyMap<IMechPart, IPartMesh> {
  const join = fitting.get('join');
  const first: IEquippedPart | undefined = fitting.values().next().value;
  const family = first?.style?.family;
  if (!join || !family || ![...fitting.values()].every(untilted)) return NONE;
  const meshes = new Map<IMechPart, IPartMesh>();
  for (const t of plan(fitting, family, first.style?.rating ?? 5)) {
    const d = t.host.center[1] - join.center[1];
    if (Math.abs(d) < 1e-6) continue;
    // Catchlights and launch-tube mouths need fewer facets.
    const tiny =
      t.profile.cx !== undefined ||
      Math.max(t.host.size[0], t.host.size[2]) < 1.96;
    meshes.set(t.part, lathe(t, d > 0 ? 1 : -1, tiny ? 12 : 20));
  }
  return meshes;
}

/**
 * Close-range machined meshes for installed fittings, in each part's own
 * local frame (the frame `loft` uses). Parts absent from the map keep the
 * loft. The board level (`close=false`) always keeps the loft.
 */
export function machinedMeshes(
  parts: readonly IMechPart[],
  close: boolean,
): ReadonlyMap<IMechPart, IPartMesh> {
  if (!close) return NONE;
  const out = new Map<IMechPart, IPartMesh>();
  for (const fitting of fittings(parts).values()) {
    const join = fitting.get('join');
    if (!join) continue;
    let meshes = cache.get(join);
    if (!meshes) cache.set(join, (meshes = machineFitting(fitting)));
    for (const [part, mesh] of meshes) out.set(part, mesh);
  }
  return out;
}
