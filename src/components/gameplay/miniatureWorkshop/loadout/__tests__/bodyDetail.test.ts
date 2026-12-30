import type { VoxelDetail } from '../types';

/**
 * Finer voxel detail on the existing miniature bodies.
 *
 * Geometry is checked through the shared mesh vertex path, not through the
 * helpers that place the detail, so a placement bug cannot hide itself.
 */
import {
  MechPartGroup,
  type IMechPart,
  type Vec3,
} from '../../../tabletop/mechKitParts';
import {
  MechPosture,
  placeOnGround,
  type V3,
} from '../../../tabletop/mechMeshGround';
import { buildWorkshopModel } from '../../buildModel';
import { workshopRoster } from '../../catalog';
import { detailBody } from '../bodyDetail';
import { studyRuns } from '../surfaces/studyDetail';

// Looked up once: Jest's test environments make each global read dear.
const { abs, max, min } = Math;

const FINE = 'fine-';
const isFine = (part: IMechPart) => part.id.startsWith(FINE);
const recipe = (id: string) =>
  workshopRoster.find((item) => item.referenceId === id)!;

// With this projector the ground frame is model x, -y, z.
const project = (x: number, y: number, h: number) => ({ x, y: y - h });
const pose = { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing };

function vertices(parts: readonly IMechPart[]): V3[][] {
  return placeOnGround(parts, pose, project).parts.map((p) =>
    p.verts.map(([x, y, z]) => [x, -y, z] as V3),
  );
}

interface IFrame {
  readonly part: IMechPart;
  readonly axes: readonly V3[];
  readonly half: Vec3;
}

// Recover each part's rotation from the mesh path with a bevel-free unit box.
function frames(parts: readonly IMechPart[]): IFrame[] {
  const probes = parts.map((part) => ({
    ...part,
    center: [0, 0, 0] as Vec3,
    size: [2, 2, 2] as Vec3,
    bevel: 0,
  }));
  return vertices(probes).map((verts, i) => {
    // Bottom ring: (-,-), (+,-), (+,+), (-,+); top ring repeats above.
    const [a, b, , d] = verts;
    const e = verts[4]!;
    const axis = (to: V3): V3 => [
      (to[0] - a![0]) / 2,
      (to[1] - a![1]) / 2,
      (to[2] - a![2]) / 2,
    ];
    const part = parts[i]!;
    return {
      part,
      axes: [axis(b!), axis(d!), axis(e)],
      half: part.size.map((s) => s / 2) as unknown as Vec3,
    };
  });
}

const dot = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

function local(frame: IFrame, point: readonly number[]): V3 {
  const rel = point.map((v, k) => v - frame.part.center[k]!);
  return frame.axes.map((axis) => dot(axis, rel)) as unknown as V3;
}

// The same measure as `local`, but it stops at the first axis on which the
// point is outside: the audit asks this for every pair of parts.
function inside(frame: IFrame, point: readonly number[], pad: number): boolean {
  const { center } = frame.part;
  const x = point[0]! - center[0];
  const y = point[1]! - center[1];
  const z = point[2]! - center[2];
  for (let k = 0; k < 3; k++) {
    const axis = frame.axes[k]!;
    const v = axis[0]! * x + axis[1]! * y + axis[2]! * z;
    if (!(abs(v) < frame.half[k]! + pad)) return false;
  }
  return true;
}

// Interior samples of a detail part, kept clear of its own skin.
function samples(frame: IFrame): V3[] {
  const out: V3[] = [];
  const steps = [-0.7, 0, 0.7];
  for (const u of steps)
    for (const v of steps)
      for (const w of steps) {
        const l = [u, v, w].map((s, k) => s * frame.half[k]!);
        out.push(
          frame.part.center.map(
            (c, k) =>
              c +
              frame.axes[0]![k]! * l[0]! +
              frame.axes[1]![k]! * l[1]! +
              frame.axes[2]![k]! * l[2]!,
          ) as unknown as V3,
        );
      }
  return out;
}

// The six face centres pushed just outside the box.
function faceProbes(frame: IFrame): V3[] {
  const out: V3[] = [];
  for (let k = 0; k < 3; k++)
    for (const sign of [-1, 1]) {
      const reach = sign * (frame.half[k]! + 0.02);
      out.push(
        frame.part.center.map(
          (c, j) => c + frame.axes[k]![j]! * reach,
        ) as unknown as V3,
      );
    }
  return out;
}

function extent(parts: readonly IMechPart[]) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const verts of vertices(parts))
    for (const v of verts)
      for (let k = 0; k < 3; k++) {
        low[k] = min(low[k]!, v[k]!);
        high[k] = max(high[k]!, v[k]!);
      }
  return { low, high };
}

/** Every structural check that applies to one detailed body. */
function audit(base: readonly IMechPart[], out: readonly IMechPart[]) {
  const fine = out.filter(isFine);
  const all = frames(out);
  const problems: string[] = [];
  const byId = new Map(out.map((part, i) => [part.id, all[i]!]));
  if (byId.size !== out.length) problems.push('duplicate ids');
  if (out.slice(0, base.length).some((part, i) => part !== base[i]))
    problems.push('base parts changed');
  // The mesh path agrees with each detail's own corners, so detail
  // inherits tilts the renderer will actually draw.
  const verts = vertices(fine);
  fine.forEach((part, i) => {
    const frame = byId.get(part.id)!;
    if (part.bevel !== 0) problems.push(part.id + ' bevelled');
    for (const v of verts[i]!) {
      const l = local(frame, v);
      if (l.some((x, k) => Math.abs(Math.abs(x) - frame.half[k]!) > 1e-6))
        problems.push(part.id + ' corner off its box');
    }
    if (verts[i]!.some((v) => v[2] < 0))
      problems.push(part.id + ' below ground');
    // Solid detail never enters another part.
    const interior = samples(frame);
    for (const other of all) {
      if (other.part === part) continue;
      if (interior.some((s) => inside(other, s, -1e-6)))
        problems.push(part.id + ' overlaps ' + other.part.id);
    }
    // Some face touches an earlier part, so nothing floats.
    const earlier = all.slice(0, base.length + i);
    if (!faceProbes(frame).some((p) => earlier.some((f) => inside(f, p, 0))))
      problems.push(part.id + ' floats');
    if (
      part.group !== MechPartGroup.Lower &&
      part.group !== MechPartGroup.Upper
    )
      problems.push(part.id + ' group');
  });
  return problems;
}

const atlas = buildWorkshopModel(recipe('atlas-as7-d'));
const marauder = buildWorkshopModel(recipe('marauder-mad-3r'));

describe('detailBody', () => {
  it('audits a box as open at every face and narrowed by a negative pad', () => {
    const center: Vec3 = [5, -3, 20];
    const box = { ...atlas[0]!, center, size: [2, 4, 6] as Vec3 };
    const [frame] = frames([{ ...box, pitch: 0, roll: 0, yaw: 0 }]);
    for (let k = 0; k < 3; k++)
      for (const sign of [-1, 1]) {
        const at = (reach: number) =>
          center.map((c, j) => (j === k ? c + sign * reach : c));
        const half = box.size[k]! / 2;
        expect(inside(frame!, at(half), 0)).toBe(false);
        expect(inside(frame!, at(half - 0.25), 0)).toBe(true);
        expect(inside(frame!, at(half - 0.25), -0.5)).toBe(false);
      }
  });

  it('returns the original list at detail 1', () => {
    expect(detailBody(atlas, 'atlas-as7-d', 1)).toBe(atlas);
    const ordinary = buildWorkshopModel(workshopRoster[0]!);
    expect(detailBody(ordinary, workshopRoster[0]!.referenceId, 1)).toBe(
      ordinary,
    );
  });

  describe.each([
    ['atlas-as7-d', atlas],
    ['marauder-mad-3r', marauder],
  ] as const)('%s study', (id, base) => {
    it.each([2, 4] as const)('adds grid-aligned detail at %i', (detail) => {
      const out = detailBody(base, id, detail);
      const fine = out.filter(isFine);
      expect(audit(base, out)).toEqual([]);
      expect(fine.length).toBeGreaterThan(0);
      // Every authored run survives the clearance checks.
      expect(fine.map((p) => p.id)).toEqual(
        studyRuns
          .get(id)!
          .runs.filter((run) => run.level <= detail)
          .map((run) => run.id),
      );
      const step = 1 / detail;
      for (const part of fine) {
        expect(part.pitch ?? 0).toBe(0);
        expect(part.roll ?? 0).toBe(0);
        expect(part.yaw ?? 0).toBe(0);
        for (let k = 0; k < 3; k++) {
          for (const edge of [-1, 1]) {
            const v = part.center[k] + (edge * part.size[k]) / 2;
            expect(Number.isInteger(v / step)).toBe(true);
          }
        }
      }
      // Level 2 stays on half steps; level 4 adds real quarter steps.
      const quarter = fine.filter((p) => p.size.some((s) => s === 0.25));
      if (detail === 2) expect(quarter).toEqual([]);
      else expect(quarter.length).toBeGreaterThan(0);
    });
  });

  it('carves the expressive Atlas mask, shoulders, legs and boots', () => {
    const ids = detailBody(atlas, 'atlas-as7-d', 4)
      .filter(isFine)
      .map((p) => p.id);
    for (const prefix of [
      'fine-brow-ridge',
      'fine-socket',
      'fine-cheek-boss',
      'fine-fang',
      'fine-pad-lip',
      'fine-deltoid',
      'fine-greave-ridge',
      'fine-knee-boss',
      'fine-heel',
      'fine-lug',
    ])
      expect(ids.some((i) => i.startsWith(prefix))).toBe(true);
    // The missile rack and the arms belong to the attachment engine.
    expect(ids.some((i) => /rack|port|hand|forearm|socket-0/.test(i))).toBe(
      false,
    );
  });

  it('carves the Marauder cockpit, carapace, reverse legs and rear vents', () => {
    const out = detailBody(marauder, 'marauder-mad-3r', 4);
    const fine = out.filter(isFine);
    const ids = fine.map((p) => p.id);
    for (const prefix of [
      'fine-canopy-sill',
      'fine-brow-strip',
      'fine-chine',
      'fine-vent-frame',
      'fine-vent-slat',
      'fine-hock-knee',
      'fine-heel-spur',
      'fine-talon-guard',
    ])
      expect(ids.some((i) => i.startsWith(prefix))).toBe(true);
    // Nothing reaches the pods or the crest gun.
    const crest = out.find((p) => p.id === 'saddle')!;
    for (const part of fine) {
      expect(part.center[0] > 18 && part.center[2] < 22).toBe(false);
      expect(
        Math.abs(part.center[0] - crest.center[0]) < 3 && part.center[2] > 34,
      ).toBe(false);
    }
    // Rear vents sit behind the shell.
    const torso = out.find((p) => p.id === 'torso')!;
    const back = torso.center[1] - torso.size[1] / 2;
    expect(
      fine.filter((p) => p.id.startsWith('fine-vent') && p.center[1] < back)
        .length,
    ).toBeGreaterThanOrEqual(6);
  });

  it('details every catalog body without loss, overlap, floating or growth', () => {
    const report: string[] = [];
    let base2 = 0;
    let base4 = 0;
    let fine2 = 0;
    let fine4 = 0;
    for (const entry of workshopRoster) {
      const base = buildWorkshopModel(entry);
      const before = extent(base);
      for (const detail of [2, 4] as const) {
        const out = detailBody(base, entry.referenceId, detail);
        const fine = out.filter(isFine);
        const problems = audit(base, out);
        if (problems.length)
          report.push(entry.referenceId + '@' + detail + ': ' + problems[0]);
        // Both legs and the upper body carry detail at every level.
        const legs = new Set(
          fine
            .filter((p) => p.group === MechPartGroup.Lower)
            .map((p) => Math.sign(p.center[0])),
        );
        if (!legs.has(1) || !legs.has(-1))
          report.push(entry.referenceId + '@' + detail + ': bare leg');
        if (!fine.some((p) => p.group === MechPartGroup.Upper))
          report.push(entry.referenceId + '@' + detail + ': bare body');
        if (!fine.some((part) => Math.min(...part.size) === 1 / detail))
          report.push(entry.referenceId + '@' + detail + ': missing fine step');
        const after = extent(out);
        for (let k = 0; k < 3; k++) {
          if (
            before.low[k]! - after.low[k]! > 0.76 ||
            after.high[k]! - before.high[k]! > 0.76
          )
            report.push(entry.referenceId + '@' + detail + ': grew');
        }
        if (after.low[2] !== before.low[2])
          report.push(entry.referenceId + '@' + detail + ': ground moved');
        const steps = new Set(
          fine.map((p) => Math.min(...p.size)).map((s) => s * detail),
        );
        if ([...steps].some((s) => !Number.isInteger(s)))
          report.push(entry.referenceId + '@' + detail + ': off-step');
        if (detail === 2) {
          base2 += base.length;
          fine2 += fine.length;
        } else {
          base4 += base.length;
          fine4 += fine.length;
        }
      }
    }
    expect(report).toEqual([]);
    expect(workshopRoster.length).toBeGreaterThanOrEqual(754);
    // Visible in the run log for the hand-off report.
    process.stdout.write(
      `parts: base ${base2} +${fine2} at 2, base ${base4} +${fine4} at 4\n`,
    );
  });

  it('only decorates anatomy, never arms, shoulder equipment, packs or accents', () => {
    const anatomy =
      /^(foot|toe|shin|thigh|joint|heel|knee-guard|pelvis|belt|torso|head|visor|prow|chin-rail|underbody|sill|buttress|flare|breastplate|slab-cheek)(-|$)/;
    for (const entry of workshopRoster.slice(0, 120)) {
      const base = buildWorkshopModel(entry);
      if (entry.referenceId === 'atlas-as7-d') continue;
      if (entry.referenceId === 'marauder-mad-3r') continue;
      const out = detailBody(base, entry.referenceId, 4);
      const ids = new Set(base.map((p) => p.id));
      for (const part of out.filter(isFine)) {
        const host = part.id.slice(FINE.length).split(':')[0]!;
        expect(ids.has(host) || host.startsWith(FINE)).toBe(true);
        expect(anatomy.test(host)).toBe(true);
      }
    }
  });

  it('moves or drops detail that something else already occupies, on both sides', () => {
    const entry = workshopRoster.find((item) => item.stance === 'runner')!;
    const base = buildWorkshopModel(entry);
    const open = detailBody(base, entry.referenceId, 2);
    const greave = open.find((p) => p.id === 'fine-shin-l:greave')!;
    expect(greave).toBeDefined();
    // A later attachment fills the space the left greave used.
    const blocker: IMechPart = {
      ...greave,
      id: 'blocker',
      size: greave.size.map((s) => s + 0.5) as unknown as Vec3,
      bevel: 0,
    };
    const blocked = [...base, blocker];
    const out = detailBody(blocked, entry.referenceId, 2);
    expect(audit(blocked, out)).toEqual([]);
    const moved = (id: string) =>
      out.find((p) => p.id === id)?.center.join() ?? 'none';
    expect(moved('fine-shin-l:greave')).not.toBe(greave.center.join());
    // The right greave follows its partner rather than standing alone.
    expect(moved('fine-shin-r:greave') === 'none').toBe(
      moved('fine-shin-l:greave') === 'none',
    );
  });

  it('is deterministic, bounded on reapplication and never rolls dice', () => {
    const spy = jest.spyOn(Math, 'random');
    for (const entry of workshopRoster.slice(0, 40)) {
      const base = buildWorkshopModel(entry);
      for (const detail of [2, 4] as VoxelDetail[]) {
        const once = detailBody(base, entry.referenceId, detail);
        expect(detailBody(base, entry.referenceId, detail)).toEqual(once);
        expect(detailBody(once, entry.referenceId, detail)).toEqual(once);
      }
      const four = detailBody(base, entry.referenceId, 4);
      expect(detailBody(four, entry.referenceId, 2)).toEqual(
        detailBody(base, entry.referenceId, 2),
      );
    }
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
