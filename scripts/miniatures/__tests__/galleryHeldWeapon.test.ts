/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type {
  ISeatHardpoint,
  ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  ChassisSource,
  SectionCutMode as Mode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { exerciseLoadout, type GalleryTable } from '../gallery/refine';
import { detailComparison } from '../gallery/registration';
import { repairFragments } from '../gallery/repairFragments';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { seatScene } from '../gallery/seatProjection';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { supportedFragments } from '../gallery/verifyFragments';
import { printWithToolRetained } from './galleryHeldTool.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 35;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function model(sign: number, defect = '') {
  const left = sign < 0;
  const [torso, arm, forearm, hand] = left
    ? [S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND]
    : [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND];
  const box = (
    group: G,
    at: FrameVec3,
    size: FrameVec3,
    material = M.Armor,
  ): IMiniatureSurface => {
    const shape = new BoxGeometry(...size, material === M.Weapon ? 9 : 1)
      .translate(sign * at[0], at[1], at[2])
      .toNonIndexed();
    return {
      group,
      material,
      positions: new Float32Array(shape.getAttribute('position').array),
      normals: new Float32Array(shape.getAttribute('normal').array),
      indices: Uint32Array.from(
        { length: shape.getAttribute('position').count },
        (_, i) => i,
      ),
    };
  };
  const base = box(G.Lower, [0, 0, 9.75], [11, 11, 19.5]);
  const chest = box(G.Upper, [0, 0, 27], [10.4, 7, 9], M.Helmet);
  const shoulder = box(G.Upper, [7.3, 0.25, 29], [5.1, 5.75, 5.5]);
  const link = box(G.Upper, [10, 4, 26.75], [6.4, 6.5, 6]);
  const cuff = box(G.Upper, [10, 8.25, 22.75], [5, 6.5, 4.5]);
  const palm = box(G.Upper, [9, 11.75, 20.75], [4.75, 3, 3.5]);
  const fingers = [7.5, 10].flatMap((x) => [
    box(G.Upper, [x, 13, 21], [1.5, 2, 3]),
    box(
      G.Lower,
      [x + (defect === 'broken' && x === 7.5 ? 0.125 : 0), 13, 19],
      [1.5, 2, 1],
    ),
  ]);
  const blade = box(G.Upper, [18, 12.5, 21], [27, 0.7, 0.75], M.Weapon);
  for (let i = 0; i < blade.positions.length; i += 3) {
    const distance = sign * blade.positions[i] - 9;
    blade.positions[i + 1] -= distance * 0.22;
    if (defect === 'fin' && distance > 10)
      blade.positions[i + 2] += Math.sign(blade.positions[i + 2] - 21) * 3;
    blade.positions[i + 2] += (defect === 'loose' ? 5 : 0) - distance * 0.5;
  }
  const body = [base, chest, shoulder, link, cuff, palm, ...fingers, blade];
  if (defect === 'ambiguous') body.push(box(G.Upper, [25, 4, 25], [2, 2, 2]));
  const cuts = [torso, arm, forearm, hand].map(
    (section, i): ISectionCut => ({
      section,
      group: G.Upper,
      mode: Mode.CLIP_AND_CAP,
      ...(i < 2
        ? {
            plane: {
              point: [(i ? 18 : 11) * sign, 0, 0],
              normal: [sign, 0, 0],
            },
          }
        : {
            plane: {
              point: [18 * sign, 0, i === 2 ? 11 : 10],
              normal: [0, 0, -1],
            },
            clipBounds: true,
            bounds: {
              lo: [left ? -32 : 18, 0, 8],
              hi: [left ? -18 : 32, 16, 32],
            },
          }),
    }),
  );
  return {
    body,
    cuts,
    hand,
    arm,
    torso,
    forearm,
    base,
    chest,
    shoulder,
    link,
    cuff,
  };
}
it.each([-1, 1])(
  'follows a gripped blade beyond the nominal arm on side %s and rejects an unproved grip',
  (sign) => {
    const {
      body,
      cuts,
      hand,
      forearm,
      arm,
      torso,
      base,
      chest,
      shoulder,
      link,
      cuff,
    } = model(sign);
    const result = repairFragments(body, cuts, C.BIPED);
    expect(result?.repairs).toEqual([
      { section: hand, shells: [1, 2], triangles: 24 },
    ]);
    const retained = [base, chest, shoulder, link, cuff];
    for (const id of [hand, forearm, arm, torso]) {
      const after = segmentBodySurfaces(
        result!.surfaces,
        sectionSubtree(id, C.BIPED),
        result!.cuts,
      );
      expect(surfaceDigest(after.surfaces)).toBe(surfaceDigest(retained));
      retained.pop();
    }
    for (const detail of ['loose', 'broken', 'fin', 'ambiguous']) {
      const bad = model(sign, detail);
      expect(repairFragments(bad.body, bad.cuts, C.BIPED)).toBeUndefined();
    }
    expect(repairFragments(body, cuts, C.QUAD)).toBeUndefined();
  },
);

itWithModels(
  'keeps the Rokurokubi sword in the hand and the added gun on the forearm at both detail levels',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['rokurokubi-rk-4k']);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const print = selectGalleryPrint(job, recipes, rosters, directory);
    expect(print.asset.id).toBe('rokurokubi-rk-4t');
    expect(rosters.get(print.stockId)!.warnings).toContainEqual(
      expect.stringContaining('missing-style:mount:recovered:sword:Right Arm'),
    );
    const retained = printWithToolRetained(print);
    let previous: ISeatHardpoint[] | undefined;
    for (const level of ['studio', 'board'] as const) {
      const {
        strip: { surfaces: source, removals },
      } = retained[level];
      const before = surfaceDigest(source);
      const seed = fitGalleryCuts(source, print.geometry);
      const original = refineGalleryCuts(source, print.geometry, seed);
      const repair = repairFragments(source, original, C.BIPED);
      const body = repair?.surfaces ?? source,
        cuts = repair?.cuts ?? original;
      const seats = fitGallerySeats(
        body,
        print.geometry,
        cuts,
        removals,
        previous,
      );
      const mesh = stripMesh(body, G.Upper);
      const blade = mesh.shells.reduce((a, b) => (a.hi[0] > b.hi[0] ? a : b));
      const reach = Math.max(
        ...mesh.shells.filter((s) => s !== blade).map((s) => s.hi[0]),
      );
      expect(blade.hi[0]).toBeGreaterThan(2 * reach);
      const seat = seats.find((s) => s.location === L.RIGHT_ARM)!;
      const [x, y, z] = seatContact(seat);
      const closest = frontFace(mesh, undefined, x, z, 1);
      expect(closest.shell).toBeDefined();
      expect(closest.shell).not.toBe(blade.id);
      expect(closest.depth).toBeCloseTo(y, 4);
      expect(seat.section).toBe(S.RIGHT_FOREARM);
      expect(repair?.repairs).toEqual([
        {
          section: S.RIGHT_HAND,
          shells: expect.any(Array),
          triangles: level === 'studio' ? 316 : 68,
        },
      ]);
      expect(
        supportedFragments(body).filter((f) => f.group === G.Lower),
      ).toEqual([]);
      expect(surfaceDigest(source)).toBe(before);
      const originalUpper = source.filter((s) => s.group === G.Upper);
      expect(
        surfaceDigest(
          body
            .filter((s) => s.group === G.Upper)
            .slice(0, originalUpper.length),
        ),
      ).toBe(surfaceDigest(originalUpper));
      const scene = seatScene(body, print.geometry, cuts)!;
      for (const view of [
        scene.view(false),
        scene.view(true),
        scene.view(false, Math.PI / 6),
      ]) {
        const tips = view.samples.filter((p) => p && p.at[0] > reach);
        expect(tips.length).toBeGreaterThan(0);
        expect(tips.every((p) => p!.section === S.RIGHT_HAND)).toBe(true);
      }
      const table: GalleryTable = {
        version: 1,
        chassisId: print.asset.id,
        configuration: C.BIPED,
        source: ChassisSource.GALLERY_CANDIDATE,
        sections: print.geometry.sections,
        joints: [],
        hardpoints: seats,
        sectionCuts: cuts,
      };
      const loadout = exerciseLoadout(C.BIPED).filter(
        (m) => m.location === L.LEFT_ARM || m.location === L.RIGHT_ARM,
      );
      const lower = surfaceDigest(body.filter((s) => s.group === G.Lower));
      const [lx, , lz] = seatContact(
        seats.find((s) => s.location === L.LEFT_ARM)!,
      );
      const other = frontFace(mesh, undefined, lx, lz, 1);
      for (const id of [
        S.RIGHT_HAND,
        S.RIGHT_FOREARM,
        S.RIGHT_UPPER_ARM,
        S.RIGHT_TORSO,
      ]) {
        const omittedSections = sectionSubtree(id, C.BIPED);
        const lost = segmentBodySurfaces(body, omittedSections, cuts);
        const direct = cuts.find((c) => c.section === id)!;
        expect(direct.mode).toBe(Mode.REMOVE_SHELLS);
        expect(lost.capTriangles).toBe(0);
        expect(surfaceDigest(lost.surfaces)).toBe(
          surfaceDigest(segmentBodySurfaces(body, [id], [direct]).surfaces),
        );
        expect(
          surfaceDigest(lost.surfaces.filter((s) => s.group === G.Lower)),
        ).toBe(lower);
        const after = stripMesh(lost.surfaces, G.Upper);
        expect(groupBounds(lost.surfaces, G.Upper).hi[0]).toBeLessThanOrEqual(
          reach,
        );
        expect(frontFace(after, undefined, lx, lz, 1).depth).toBeCloseTo(
          other.depth,
          4,
        );
        expect(
          Math.abs(frontFace(after, undefined, x, z, 1).depth - y) < 1e-4,
        ).toBe(id === S.RIGHT_HAND);
        const built = assembleCustomMount({
          tonnage: TONNAGE,
          assetId: print.asset.id,
          level,
          bodySurfaces: body,
          table,
          loadout,
          omittedSections,
        });
        expect(built.placements.map((p) => p.hardpointId).sort()).toEqual(
          id === S.RIGHT_HAND ? ['la-front', 'ra-front'] : ['la-front'],
        );
      }
      if (previous)
        expect(
          detailComparison(previous, seats).filter((s) => s.issue),
        ).toEqual([]);
      previous = seats;
    }
  },
  60000,
);
