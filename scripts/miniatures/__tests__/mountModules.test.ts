/**
 * Registry rules for weapon modules: every registered style builds at both
 * levels, sits on the weapon plug, stays a sane size for its class, has the
 * tubes or barrels its id implies and builds identically twice. The checks
 * are pure functions here so deliberately broken builds can prove they bite.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IAuthoredPart } from '@/components/gameplay/miniatureWorkshop/sculpture/surface';

import { M } from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { MODULE_PLUG } from '../mounts/contract';
import {
  LEVELS,
  MountLevel,
  sculpt,
  surfaceDigest,
  surfaces,
} from '../mounts/geometry';
import {
  isModuleStyle,
  MODULE_REVISION,
  MODULE_STYLES,
  parseStyle,
  sculptModule,
} from '../mounts/weapons';
import { isLauncherStyle, launcherOpenings } from '../mounts/weapons/layout';

/** Styles the Wasp seats need first (backlog 2026-12-18). */
const WASP_STYLES = [
  'missile.mml.s1.r3',
  'missile.mml.s1.r5',
  'missile.mrm.s2.r10',
  'missile.thunderbolt.s1.r5',
];

const STYLE_ID = /^[a-z-]+(?:\.[a-z-]+)?\.s[123](?:\.r\d+)?$/;

/** Openings and muzzles a style id implies: a launcher's openings come from
 * the layout rule's one owner (`launcherOpenings`), one crown per barrel. */
function expectedBores(style: string): {
  tubes: number;
  barrels: number;
} {
  if (isLauncherStyle(style))
    return { tubes: launcherOpenings(style), barrels: 0 };
  const { family, variant, rating } = parseStyle(style);
  if (family === 'artillery' && variant === 'mortar')
    return { tubes: rating ?? 1, barrels: 0 };
  if (family === 'rotary') return { tubes: 0, barrels: 6 };
  if (family === 'machine-gun' && variant === 'ams')
    return { tubes: 0, barrels: 4 };
  if (family === 'machine-gun' && variant === 'array')
    return { tubes: 0, barrels: 4 };
  if (family === 'laser' && variant === 'blazer')
    return { tubes: 0, barrels: 2 };
  return { tubes: 0, barrels: 1 };
}

/** Largest half-width or half-height (module units) and length per class. */
const LIMITS: Record<number, { half: number; length: number }> = {
  1: { half: 2.05, length: 11 },
  2: { half: 2.35, length: 12 },
  3: { half: 2.65, length: 13 },
};

function bounds(parts: readonly IAuthoredPart[]) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts)
    for (let i = 0; i < p.skin.positions.length; i += 3)
      for (let a = 0; a < 3; a++) {
        const v = p.skin.positions[i + a] * p.size[a] + p.center[a];
        lo[a] = Math.min(lo[a], v);
        hi[a] = Math.max(hi[a], v);
      }
  return { lo, hi };
}

/** Every rule a built module must meet at one level. */
function moduleErrors(
  style: string,
  parts: readonly IAuthoredPart[],
): string[] {
  const errors: string[] = [];
  if (!parts.length) return [style + ': no geometry'];
  const { size } = parseStyle(style);
  const { lo, hi } = bounds(parts);
  if (![...lo, ...hi].every(Number.isFinite))
    return [style + ': non-finite geometry'];
  // The plug is the origin; the module starts on the plug face, bore +Y.
  if (Math.abs(lo[1]) > 0.01)
    errors.push(`${style}: rear face at y=${lo[1].toFixed(3)}, not the plug`);
  if (!(lo[0] < 0 && hi[0] > 0 && lo[2] < 0 && hi[2] > 0))
    errors.push(style + ': plug origin lies outside the module section');
  const limit = LIMITS[size];
  const half = Math.max(-lo[0], hi[0], -lo[2], hi[2]);
  if (half > limit.half)
    errors.push(
      `${style}: ${half.toFixed(2)} u off axis, class limit ${limit.half}`,
    );
  if (hi[1] > limit.length || hi[1] < 3.5)
    errors.push(
      `${style}: ${hi[1].toFixed(2)} u long, class limit ${limit.length}`,
    );
  for (let a = 0; a < 3; a++)
    if (hi[a] - lo[a] < 0.5) errors.push(style + ': paper thin on axis ' + a);
  const ids = parts.map((p) => p.id);
  const tubes = ids.filter((id) => /\/well\/\d+$/.test(id)).length;
  const barrels = ids.filter((id) => /\/crown$/.test(id)).length;
  const want = expectedBores(style);
  if (tubes !== want.tubes)
    errors.push(`${style}: ${tubes} tubes, id implies ${want.tubes}`);
  if (barrels !== want.barrels)
    errors.push(`${style}: ${barrels} barrels, id implies ${want.barrels}`);
  return errors;
}

const build = (style: (typeof MODULE_STYLES)[number], level: MountLevel) =>
  sculpt(level, (f) => sculptModule(f, style));

type Vec = readonly [number, number, number];

/** View directions, pointing from the module towards the eye. */
const SIGHTS: Readonly<Record<string, Vec>> = {
  side: [1, 0, 0],
  top: [0, 0, 1],
  front: [0, 1, 0],
  'quarter-left': [0.6, -0.6, 0.53],
  'quarter-right': [-0.6, -0.6, 0.53],
};

const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec): Vec => {
  const n = Math.hypot(...a);
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** Raster cell of the sight-line measures, in module units. */
const CELL = 0.04;

interface IDepthMap {
  readonly W: number;
  readonly H: number;
  /** First-surface distance towards the eye per cell; -Infinity is empty. */
  readonly depth: Float64Array;
  /** Bore-axis position of that surface. */
  readonly along: Float64Array;
  /** Module length along the bore. */
  readonly len: number;
  /** True when grid columns (i) run across the bore, else rows (j) do. */
  readonly acrossColumns: boolean;
}

/** Rasterise a module's triangles on a 0.04 u grid, seen from `towards`. */
function depthMap(parts: readonly IAuthoredPart[], towards: Vec): IDepthMap {
  const cell = CELL;
  const d = unit(towards);
  const u = unit(cross(Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0], d));
  const v = cross(d, u);
  const tris: number[][] = [];
  let len = 0;
  for (const s of surfaces(parts)) {
    const p = s.positions;
    const at = (i: number): Vec => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
    for (let k = 0; k < s.indices.length; k += 3) {
      const t: number[] = [];
      for (const q of [0, 1, 2].map((j) => at(s.indices[k + j]))) {
        const dot = (a: Vec) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2];
        t.push(dot(u), dot(v), dot(d), q[1]);
        len = Math.max(len, q[1]);
      }
      tris.push(t);
    }
  }
  let lx = Infinity,
    ly = Infinity,
    hx = -Infinity,
    hy = -Infinity;
  for (const t of tris)
    for (let k = 0; k < 12; k += 4) {
      lx = Math.min(lx, t[k]);
      hx = Math.max(hx, t[k]);
      ly = Math.min(ly, t[k + 1]);
      hy = Math.max(hy, t[k + 1]);
    }
  const W = Math.ceil((hx - lx) / cell) + 1,
    H = Math.ceil((hy - ly) / cell) + 1;
  const depth = new Float64Array(W * H).fill(-Infinity);
  const along = new Float64Array(W * H);
  for (const [ax, ay, az, aw, bx, by, bz, bw, cx, cy, cz, cw] of tris) {
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - lx) / cell));
    const i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx, cx) - lx) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - ly) / cell));
    const j1 = Math.min(H - 1, Math.ceil((Math.max(ay, by, cy) - ly) / cell));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const px = lx + i * cell,
          py = ly + j * cell;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const z = w0 * az + w1 * bz + w2 * cz;
        if (z <= depth[j * W + i]) continue;
        depth[j * W + i] = z;
        along[j * W + i] = w0 * aw + w1 * bw + w2 * cw;
      }
  }
  // The image axis across the bore is the one the bore projects onto least.
  const acrossColumns = Math.abs(u[1]) <= Math.abs(v[1]);
  return { W, H, depth, along, len, acrossColumns };
}

/**
 * Lines of sight through a module from one direction. `holes` is the share
 * of the outline that is empty while covered on both sides in both grid
 * directions (daylight through a frame). `deep` is the share of the middle
 * of the body (30-90 % of its length) whose first surface lies more than
 * 0.5 u behind the nearest one: an empty bay behind bare rails.
 */
function sightLines(
  parts: readonly IAuthoredPart[],
  towards: Vec,
): { holes: number; deep: number } {
  const { W, H, depth, along, len } = depthMap(parts, towards);
  const hit = (k: number) => depth[k] > -Infinity;
  const rowLo = new Int32Array(H).fill(W),
    rowHi = new Int32Array(H).fill(-1),
    colLo = new Int32Array(W).fill(H),
    colHi = new Int32Array(W).fill(-1);
  let near = -Infinity;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++)
      if (hit(j * W + i)) {
        near = Math.max(near, depth[j * W + i]);
        rowLo[j] = Math.min(rowLo[j], i);
        rowHi[j] = Math.max(rowHi[j], i);
        colLo[i] = Math.min(colLo[i], j);
        colHi[i] = Math.max(colHi[i], j);
      }
  let covered = 0,
    enclosed = 0,
    body = 0,
    deep = 0;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (!hit(k)) {
        if (i > rowLo[j] && i < rowHi[j] && j > colLo[i] && j < colHi[i])
          enclosed++;
        continue;
      }
      covered++;
      if (along[k] > 0.3 * len && along[k] < 0.9 * len) {
        body++;
        if (near - depth[k] > 0.5) deep++;
      }
    }
  return {
    holes: enclosed / (covered + enclosed),
    deep: body ? deep / body : 0,
  };
}

/**
 * Surface grain of a module from one direction. `grooves` is the share of
 * the middle of the body whose first surface lies more than 0.04 u behind
 * the surfaces 0.16 u to either side of it across the bore: the dark gap
 * between two neighbouring tubes. `dents` is the share of outline positions
 * (top, bottom, left and right edges) set 0.08 u or more inside the outline
 * 0.16 u to either side: a scalloped edge.
 */
function surfaceGrain(
  parts: readonly IAuthoredPart[],
  towards: Vec,
): { grooves: number; dents: number } {
  const { W, H, depth, along, len, acrossColumns } = depthMap(parts, towards);
  const hit = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < W && j < H && depth[j * W + i] > -Infinity;
  const k = 4;
  let body = 0,
    grooves = 0;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const p = j * W + i;
      if (!hit(i, j) || along[p] < 0.3 * len || along[p] > 0.9 * len) continue;
      body++;
      const [a, b] = acrossColumns
        ? [j * W + i - k, j * W + i + k]
        : [(j - k) * W + i, (j + k) * W + i];
      const inside = acrossColumns
        ? hit(i - k, j) && hit(i + k, j)
        : hit(i, j - k) && hit(i, j + k);
      if (inside && depth[a] - depth[p] > 0.04 && depth[b] - depth[p] > 0.04)
        grooves++;
    }
  // Each edge as inward offsets: larger means further inside the outline.
  const edges: number[][] = [[], [], [], []];
  for (let i = 0; i < W; i++) {
    let lo = -1,
      hi = -1;
    for (let j = 0; j < H; j++)
      if (hit(i, j)) {
        if (lo < 0) lo = j;
        hi = j;
      }
    if (lo >= 0) {
      edges[0].push(lo);
      edges[1].push(-hi);
    }
  }
  for (let j = 0; j < H; j++) {
    let lo = -1,
      hi = -1;
    for (let i = 0; i < W; i++)
      if (hit(i, j)) {
        if (lo < 0) lo = i;
        hi = i;
      }
    if (lo >= 0) {
      edges[2].push(lo);
      edges[3].push(-hi);
    }
  }
  let positions = 0,
    dents = 0;
  for (const e of edges)
    for (let x = k; x < e.length - k; x++) {
      positions++;
      if (e[x] - e[x - k] >= 2 && e[x] - e[x + k] >= 2) dents++;
    }
  return {
    grooves: body ? grooves / body : 0,
    dents: positions ? dents / positions : 0,
  };
}

/** Faults that break a launcher into loose pipes: dark gaps between tubes
 * from the side or top, or a scalloped outline from any side. */
function looseness(style: string, parts: readonly IAuthoredPart[]): string[] {
  const errors: string[] = [];
  for (const [view, towards] of Object.entries(SIGHTS)) {
    const { grooves, dents } = surfaceGrain(parts, towards);
    if ((view === 'side' || view === 'top') && grooves > 0.01)
      errors.push(
        `${style}: ${(grooves * 100).toFixed(0)} % grooved between tubes, ${view}`,
      );
    if (dents > 0.01)
      errors.push(
        `${style}: ${(dents * 100).toFixed(1)} % scalloped outline, ${view}`,
      );
  }
  return errors;
}

/** Rocket launcher styles: every rating and size of the plain rocket rack. */
const ROCKET_STYLES = MODULE_STYLES.filter(
  (s) =>
    parseStyle(s).family === 'rocket' && parseStyle(s).variant === undefined,
);

/** Faults that let you see into or through a launcher body. */
function openings(style: string, parts: readonly IAuthoredPart[]): string[] {
  const errors: string[] = [];
  for (const [view, towards] of Object.entries(SIGHTS)) {
    const { holes, deep } = sightLines(parts, towards);
    if (holes > 0.005)
      errors.push(
        `${style}: ${(holes * 100).toFixed(1)} % see-through, ${view}`,
      );
    // From the front a launcher shows its recessed bores by design.
    if (view !== 'front' && !view.startsWith('quarter') && deep > 0.1)
      errors.push(`${style}: ${(deep * 100).toFixed(0)} % hollow, ${view}`);
  }
  return errors;
}

describe('weapon module registry', () => {
  it('registers the styles the Wasp seats need', () => {
    expect(MODULE_STYLES).toEqual(expect.arrayContaining(WASP_STYLES));
  });

  it('keys every style as family[.variant].sN[.rN], once', () => {
    for (const style of MODULE_STYLES) expect(style).toMatch(STYLE_ID);
    expect(new Set(MODULE_STYLES).size).toBe(MODULE_STYLES.length);
  });

  it('accepts registered styles on the shared weapon plug only', () => {
    expect(MODULE_PLUG).toEqual({
      id: 'weapon-plug',
      revision: MODULE_REVISION,
    });
    for (const style of MODULE_STYLES) expect(isModuleStyle(style)).toBe(true);
    expect(isModuleStyle('missile.mml.s9.r5')).toBe(false);
  });

  it.each([...MODULE_STYLES])('%s builds within its rules', (style) => {
    for (const level of LEVELS)
      expect(moduleErrors(style, build(style, level))).toEqual([]);
  });

  it('draws rocket launchers in every registered rating', () => {
    expect(ROCKET_STYLES.map((s) => parseStyle(s).rating)).toEqual([
      10, 15, 20,
    ]);
  });

  // Critique 2026-12-18 (wasp-wsp-1a): the Rocket Launcher 10 was a face
  // over bare rails, see-through from the side and top.
  it.each(ROCKET_STYLES)('%s is closed from every side', (style) => {
    for (const level of LEVELS)
      expect(openings(style, build(style, level))).toEqual([]);
  });

  // Critique 2026-12-18 round 2 (panther-pnt-14s): two stacked packs read
  // as loose pipes with dark gaps and a scalloped outline.
  it.each(ROCKET_STYLES)('%s reads as one pack, not loose pipes', (style) => {
    for (const level of LEVELS)
      expect(looseness(style, build(style, level))).toEqual([]);
  });

  it.each([...MODULE_STYLES])('%s builds identically twice', (style) => {
    for (const level of LEVELS)
      expect(surfaceDigest(surfaces(build(style, level)))).toBe(
        surfaceDigest(surfaces(build(style, level))),
      );
  });
});

describe('module rules catch broken builds', () => {
  const rack = build('missile.lrm.s2.r10', MountLevel.Studio);

  it('catches a rack with one tube too few', () => {
    let dropped = false;
    const mutant = rack.filter((p) => {
      if (dropped || !/\/well\/\d+$/.test(p.id)) return true;
      return !(dropped = true);
    });
    expect(moduleErrors('missile.lrm.s2.r10', mutant)).toEqual([
      'missile.lrm.s2.r10: 9 tubes, id implies 10',
    ]);
  });

  it('catches a module moved off its plug or grown past its class', () => {
    const shift = (dy: number, k: number) =>
      rack.map((p) => ({
        ...p,
        center: [
          p.center[0] * k,
          p.center[1] * k + dy,
          p.center[2] * k,
        ] as const,
        size: [p.size[0] * k, p.size[1] * k, p.size[2] * k] as const,
      }));
    expect(moduleErrors('missile.lrm.s2.r10', shift(0.4, 1))).toEqual([
      'missile.lrm.s2.r10: rear face at y=0.400, not the plug',
    ]);
    expect(moduleErrors('missile.lrm.s2.r10', shift(0, 1.4))).toEqual([
      'missile.lrm.s2.r10: 2.79 u off axis, class limit 2.35',
    ]);
  });

  it('catches a launcher body you can see into', () => {
    // A face and a bulkhead joined by four corner rails, daylight between.
    const cage = sculpt(MountLevel.Board, (f) => {
      f.block('bulkhead', M.Armor, [0, 0.6, 0], [3.8, 1.2, 2.2]);
      f.block('face', M.Weapon, [0, 4.6, 0], [3.8, 0.8, 2.2]);
      for (const x of [-1.8, 1.8])
        for (const z of [-1, 1])
          f.block('rail', M.Frame, [x, 2.6, z], [0.2, 3.2, 0.2]);
    });
    expect(openings('missile.lrm.s2.r10', rack)).toEqual([]);
    expect(openings('missile.lrm.s2.r10', cage)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/see-through, side$/),
        expect.stringMatching(/see-through, top$/),
      ]),
    );
    // Bare rails at the sides of an empty bay: no daylight from the side,
    // but the first surface is the far wall.
    const bay = rack.filter((p) => !/(^|\/)(housing-?1)(\/|$)/.test(p.id));
    const inset = bay.map((p) =>
      /(^|\/)box$/.test(p.id)
        ? { ...p, size: [p.size[0] * 0.4, p.size[1], p.size[2]] as const }
        : p,
    );
    expect(openings('missile.lrm.s2.r10', inset)).toEqual(
      expect.arrayContaining([expect.stringMatching(/hollow, side$/)]),
    );
  });

  it('catches a launcher drawn as loose pipes', () => {
    // Ten bare tubes, five abreast, on a dark spine: the 14S round-2 pack.
    const pipes = sculpt(MountLevel.Board, (f) => {
      f.block('spine', M.Frame, [0, 3, 0], [3, 4, 0.9]);
      for (let i = 0; i < 10; i++)
        f.rod(
          'tube/' + i,
          M.Weapon,
          [((i % 5) - 2) * 0.72, 1, i < 5 ? 0.36 : -0.36],
          [((i % 5) - 2) * 0.72, 5, i < 5 ? 0.36 : -0.36],
          0.34,
          0.04,
        );
    });
    expect(looseness('missile.lrm.s2.r10', rack)).toEqual([]);
    expect(looseness('missile.lrm.s2.r10', pipes)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/grooved between tubes, side$/),
        expect.stringMatching(/grooved between tubes, top$/),
      ]),
    );
  });

  it('catches a single-shot launcher drawn with a rack of tubes', () => {
    expect(
      moduleErrors('missile.thunderbolt.s2.r10', rack).filter((e) =>
        e.includes('tubes'),
      ),
    ).toEqual(['missile.thunderbolt.s2.r10: 10 tubes, id implies 1']);
  });
});
