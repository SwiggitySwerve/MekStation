/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { ShapeUtils, Vector2 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { chestWells } from '../gallery/chestWells';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { plates, recessedLauncher, wellGraph } from '../gallery/stripWells';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// A plate and six blind holes. One of the hole walls can be broken,
// painted as protected detail, or given a substantially shallower floor.
function panel(
  options: {
    open?: boolean;
    shield?: boolean;
    depth?: number;
    spacing?: number;
    slots?: boolean;
  } = {},
  offset = 0,
) {
  const rim = [
    [-1.5, -2],
    [1.5, -2],
    [1.5, 2],
    [-1.5, 2],
  ].map(([x, y]) => new Vector2(x, y));
  const holes = [-0.6, 0.6].flatMap((x) =>
    [-1.2, 0, 1.2].map((y) =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (-i * Math.PI) / 4;
        return new Vector2(
          x + (options.slots ? 0.04 : 0.4) * Math.cos(a),
          (y > 0 ? (options.spacing ?? y) : y) + 0.4 * Math.sin(a),
        );
      }),
    ),
  );
  const p = rim.concat(holes.flat()).flatMap((v) => [offset + v.x, 5, -v.y]);
  const idx = ShapeUtils.triangulateShape(rim, holes).flat();
  const start = idx.length / 3;
  let base = rim.length;
  for (const [j, hole] of holes.entries()) {
    const floor = p.length / 3;
    for (const v of hole)
      p.push(offset + v.x, 5 - (j === 0 ? (options.depth ?? 0.63) : 0.6), -v.y);
    for (let i = 0; i < hole.length; i++) {
      const next = (i + 1) % hole.length;
      if (j === 0 && i === 0 && options.open) continue;
      idx.push(
        base + next,
        base + i,
        floor + i,
        base + next,
        floor + i,
        floor + next,
      );
    }
    for (let i = 1; i < hole.length - 1; i++)
      idx.push(floor, floor + i + 1, floor + i);
    base += hole.length;
  }
  const back = p.length / 3;
  for (const v of rim) p.push(offset + v.x, 1, -v.y);
  for (let i = 0; i < rim.length; i++) {
    const j = (i + 1) % rim.length;
    idx.push(j, i, back + i, j, back + i, back + j);
  }
  idx.push(back, back + 2, back + 1, back, back + 3, back + 2);
  const part = (indices: number[], material: M) => ({
    positions: Float32Array.from(p),
    normals: new Float32Array(p.length),
    indices: Uint32Array.from(indices),
    group: G.Upper,
    material,
  });
  const shield = options.shield ? [part(idx.splice(3 * start, 3), M.Eye)] : [];
  return [part(idx, M.Armor), ...shield];
}

it('requires one intact, evenly spaced and unprotected bank with six independently backed mouths', () => {
  const measure = (source: ReturnType<typeof panel>, count = 6) => {
    const graph = wellGraph(stripMesh(source, G.Upper));
    return chestWells(graph, plates(graph, 1, 46), 46, count, () => true);
  };
  expect(measure(panel())?.face?.wells).toHaveLength(6);
  expect(measure(panel(), 5)).toBeUndefined();
  expect(measure(panel({ open: true }))).toBeUndefined();
  expect(measure(panel({ shield: true }))).toBeUndefined();
  expect(measure(panel({ depth: 0.25 }))).toBeUndefined();
  expect(measure(panel({ spacing: 0.84 }))).toBeUndefined();
  expect(measure(panel({ slots: true }))).toBeUndefined();
  expect(measure([...panel(), ...panel({}, 5)])).toBeUndefined();
});

itWithModels.each([
  ['hornet-hnt-151', G.Lower, 5, 'studio'],
  ['hornet-hnt-151', G.Lower, 5, 'board'],
  ['cossack-c-sk1', G.Upper, 6, 'studio'],
  ['cossack-c-sk1', G.Upper, 6, 'board'],
] as const)(
  'removes only the measured %s %s %i-tube chest plate on %s',
  (id, group, count, level) => {
    const {
      jobs: [job],
      directory,
    } = readGalleryJobs([id]);
    const source = readGalleryLevel(job.asset, level, directory);
    const mesh = stripMesh(source, group);
    const match = (n: number) => recessedLauncher(mesh, 46, 1, n, () => true);
    const fit = match(count);
    expect(fit?.face?.wells).toHaveLength(count);
    if (!fit?.face?.wells) throw Error('Missing measured plate');
    expect(match(count === 6 ? 5 : 6)).toBeUndefined();
    expect(recessedLauncher(mesh, 46, 1, count, () => false)).toBeUndefined();
    expect(fit.removed.every((t) => !mesh.protectedFaces.has(t))).toBe(true);
    const edit = new StripEdits(mesh);
    expect(edit.closeWells(fit.removed, fit.patch, fit.support)).toBe(true);
    const result = stripMesh(edit.apply(source), group);
    if (group === G.Lower) {
      // The old bores shared vertices with the interior of the housing. Once
      // removed, the sleeve must still intersect its original supporting hull.
      const [x, , z] = fit.center;
      const sleeve = frontFace(result, undefined, x, z, 1).shell!;
      expect(result.shells.length).toBe(mesh.shells.length + 1);
      expect(new ShellContacts(result).neighbors(sleeve)).toEqual([
        frontFace(mesh, undefined, x, z, 1).shell,
      ]);
    } else {
      expect(result.shells.length).toBe(mesh.shells.length);
      expect(fit.patch.material).toBe(M.Armor);
    }
    for (const p of fit.face.wells) {
      const [x, y, z] = applyFrame(fit.face.frame, [p.x, 0, p.z]);
      const old = frontFace(mesh, undefined, x, z, 1).depth;
      const now = frontFace(result, undefined, x, z, 1).depth;
      expect(now).toBeGreaterThan(old);
      expect(now).toBeLessThan(y);
    }
  },
  30_000,
);

itWithModels(
  'seats the five-tube insert on the rigid flank without cutting the legs or the opposite pod',
  async () => {
    const {
      jobs: [job],
      directory,
      recipes,
    } = readGalleryJobs(['hornet-hnt-151']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    for (const level of ['studio', 'board'] as const) {
      const row = record.levels[level];
      expect(row.removals.filter((r) => r.openings === 5)).toHaveLength(1);
      expect(row.sectionIssues).toEqual([]);
      expect(row.registrationIssues).toEqual([]);
      const seat = row.table.hardpoints.find(
        (s) => s.podFace?.profile?.wells?.length === 5,
      );
      expect(seat?.location).toBe(L.RIGHT_TORSO);
      const src = readGalleryLevel(job.asset, level, directory);
      const mesh = stripMesh(src, G.Lower);
      const fit = recessedLauncher(mesh, 46, 1, 5, () => true)!;
      const edits = new StripEdits(mesh);
      expect(edits.closeWells(fit.removed, fit.patch, fit.support)).toBe(true);
      const bare = edits.apply(src);
      const [x, y, z] = fit.center;
      for (const side of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
        const after = segmentBodySurfaces(
          bare,
          sectionSubtree(side, record.configuration),
          row.table.sectionCuts!,
        ).surfaces;
        const cut = stripMesh(after, G.Lower);
        expect(cut.shells.filter((s) => s.lo[2] === 0)).toHaveLength(2);
        const depth = frontFace(cut, undefined, x, z, 1).depth;
        if (side === S.LEFT_TORSO) expect(depth).toBeCloseTo(y, 4);
        else expect(depth).toBeLessThan(y);
      }
    }
  },
  90_000,
);
