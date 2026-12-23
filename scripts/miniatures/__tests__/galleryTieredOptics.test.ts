/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { galleryCutPlan } from '../gallery/cuts';
import { pairedDorsalLaser } from '../gallery/dorsalLaser';
import { prepareBody } from '../gallery/prepare';
import { pairedHeadOptic } from '../gallery/retainedHeadOptic';
import { seatContact } from '../gallery/seats';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const koto = galleryPrintFixture('koto-kt-p2');
const kheper = galleryPrintFixture('kheper-khp-7r');
const protectedPaint = (s: IMiniatureSurface) =>
  [M.Helmet, M.Glint, M.Eye].includes(s.material);

// Compare corners instead of vertex indices. Removing a member of one
// paint island can renumber every vertex on the remaining cockpit glass.
function protectedCorners(
  surfaces: readonly IMiniatureSurface[],
  skip = new Set<number>(),
) {
  const corners: (number | M)[] = [];
  let face = 0;
  for (const s of surfaces) {
    if (s.group !== G.Upper) continue;
    for (let i = 0; i < s.indices.length; i += 3, face++) {
      if (!protectedPaint(s) || skip.has(face)) continue;
      corners.push(s.material);
      for (const v of s.indices.subarray(i, i + 3))
        corners.push(
          ...s.positions.subarray(v * 3, v * 3 + 3),
          ...s.normals.subarray(v * 3, v * 3 + 3),
        );
    }
  }
  return corners;
}

itWithModels(
  'removes only the repeated Koto chin shaft from protected paint on both prints',
  async () => {
    const print = await koto();
    expect(print.asset.id).toBe('koto-kto-2a');
    expect(print.score.paired).toBe(4);
    expect(pairedHeadOptic(print)).toBeUndefined();
    for (const { original, strip } of [print.studio, print.board]) {
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      const at = (mesh: typeof before, z: number) =>
        frontFace(mesh, undefined, 0, z, 1);
      const chin = before.shells[at(before, 25.271).shell!];
      expect(new StripEdits(before).remove(chin.triangles)).toBe(false);
      const root = strip.removals.find((r) => r.location === L.HEAD)!;
      expect(root.removedTriangles).toBe(chin.triangles.length);
      expect(root.axis?.frame.forward).toEqual([0, 1, 0]);
      expect(root.axis?.frame.origin[1]).toBeCloseTo(chin.hi[1], 4);
      expect(root.axis?.reach).toBeCloseTo(6.83, 1);
      expect(at(after, 25.271).depth).toBeCloseTo(root.center[1], 3);
      expect(at(before, 35.284).depth).toBeGreaterThan(6.7);
      expect(at(after, 35.284).depth).toBeLessThan(1.3);
      // Removing the frontmost shaft moves the ray origin.
      expect(at(after, 29.52).depth).toBeCloseTo(at(before, 29.52).depth, 10);
      const keep = protectedCorners(original, new Set(chin.triangles));
      expect(keep).toContain(M.Eye);
      expect(protectedCorners(strip.surfaces)).toEqual(keep);
    }
  },
  90000,
);

itWithModels(
  'keeps both Koto chin shafts if one has helmet paint and preserves head loss exactly',
  async () => {
    const print = await koto();
    const { geometry } = print;
    const { roster, status } = print.stock.find((r) => r.id === print.stockId)!;
    const initial = (level: typeof print.studio) =>
      stripGalleryWeapons(level.original, geometry, roster.loadout);
    const high = initial(print.studio),
      low = initial(print.board);
    // Mark just one of the board shaft's painted triangles as protected helmet.
    const surfaces = low.surfaces.flatMap((s) => {
      if (s.material !== M.Eye || s.group !== G.Upper) return [s];
      const at = s.indices.findIndex((v) => s.positions[v * 3 + 1] > 16);
      if (at < 0) return [s];
      const i = at - (at % 3);
      return [
        { ...s, indices: s.indices.filter((_, j) => j < i || j >= i + 3) },
        { ...s, material: M.Helmet, indices: s.indices.slice(i, i + 3) },
      ];
    });
    const retained = pairedDorsalLaser(
      { high, low: { ...low, surfaces } },
      geometry,
      status,
    )!;
    for (const result of [retained.high, retained.low]) {
      expect(result.removals).toHaveLength(3);
      expect(result.warnings).toContain('strip-unresolved:Head:front:0/1');
      expect(
        frontFace(stripMesh(result.surfaces, G.Upper), undefined, 0, 25.271, 1)
          .depth,
      ).toBeGreaterThan(19);
    }
    const head = sectionSubtree(S.HEAD, geometry.configuration);
    const damaged = (body: typeof high.surfaces) =>
      surfaceDigest(
        segmentBodySurfaces(body, head, galleryCutPlan(body, geometry).refined)
          .surfaces,
      );
    expect(damaged(print.studio.strip.surfaces)).toBe(
      damaged(retained.high.surfaces),
    );
  },
  90000,
);

itWithModels(
  'fits the Koto chin and roof at their measured roots and original tips',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint('koto-kt-p2');
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('koto-kto-2a');
    expect(record.checks).toMatchObject({
      paired: 4,
      requested: 4,
      geometry: true,
      removals: true,
      custom: true,
      registration: true,
      sections: true,
    });
    expect(record.approved).toBe(false);
    expect(row.clear).toBe(4);
    for (const data of Object.values(record.levels)) {
      expect(data.warnings).not.toContain('strip-unresolved:Head:front:0/1');
      const head = data.table.hardpoints.find((p) => p.id === 'hd-front')!;
      expect(head.section).toBe(S.HEAD);
      expect(head.barrelFit?.estimated).toBeUndefined();
      expect(seatContact(head)[1]).toBeCloseTo(12.624, 2);
      expect(head.anchor.rest.forward).toEqual([0, 1, 0]);
      const ct = data.table.hardpoints.find((p) => p.id === 'ct-front')!;
      expect(ct.section).toBe(S.CENTER_TORSO);
      expect(ct.barrelFit?.estimated).toBeUndefined();
      for (const [seat, y, z] of [
        [ct, 6.863, 35.284],
        [head, 19.449, 25.271],
      ] as const) {
        const { rest } = seat.anchor;
        const outlet = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
        expect(outlet[1]).toBeCloseTo(y, 2);
        expect(outlet[2]).toBeCloseTo(z, 2);
        expect(seat.barrelFit!.width * rest.scale).toBeCloseTo(2.19453, 3);
      }
    }
  },
  90000,
);

const kheperTip = [-0.28755, 4.38396, 38.87627];
itWithModels(
  'checks the original and retained Kheper head laser on both prints',
  async () => {
    const print = await kheper();
    expect(print.score.paired).toBe(4);
    const lens = pairedHeadOptic(print)!;
    expect(lens.recessed).toBe(true);
    expect(lens.reach).toBeCloseTo(0.328, 2);
    expect(lens.frame.origin[1]).toBeCloseTo(4.71, 2);
    const back = applyFrame(lens.frame, [0, -lens.reach, 0]);
    back.forEach((n, i) => expect(n).toBeCloseTo(kheperTip[i], 3));
    expect(lens.width).toBeCloseTo(0.439, 2);
    expect(lens.frame.forward[0]).toBeCloseTo(-0.08716, 4);
    for (const { original, strip } of [print.studio, print.board]) {
      expect(surfaceDigest(strip.surfaces.filter(protectedPaint))).toBe(
        surfaceDigest(original.filter(protectedPaint)),
      );
      const at = (body: typeof original) =>
        frontFace(
          stripMesh(body, G.Upper),
          undefined,
          kheperTip[0],
          kheperTip[2],
          1,
        ).depth;
      expect(at(strip.surfaces)).toBe(at(original));
    }
    const shifted = print.board.original.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) positions[i] += 0.6;
      return { ...s, positions };
    });
    expect(
      pairedHeadOptic({
        ...print,
        board: { ...print.board, original: shifted },
      }),
    ).toBeUndefined();
  },
  90000,
);

itWithModels(
  'keeps the protected Kheper laser as a short preview at its real tip',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint('kheper-khp-7r');
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.checks).toMatchObject({
      paired: 4,
      requested: 5,
      geometry: false,
      removals: false,
      custom: true,
      registration: true,
      sections: true,
    });
    expect(record.approved).toBe(false);
    expect(record.review).toContain('strip-paired:4/5');
    await expectListedGaps(record);
    expect(row.clear).toBe(row.variants - listedVariants(record).length);
    for (const data of Object.values(record.levels)) {
      expect(data.warnings).toContain('strip-unresolved:Head:front:0/1');
      expect(data.removals.some((r) => r.location === L.HEAD)).toBe(false);
      const head = data.table.hardpoints.find((p) => p.id === 'hd-front')!;
      expect(head.section).toBe(S.HEAD);
      expect(head.barrelFit?.estimated).toBe(true);
      const { rest } = head.anchor;
      seatContact(head).forEach((v, i) =>
        expect(v).toBeCloseTo(kheperTip[i], 3),
      );
      expect(rest.forward[0]).toBeCloseTo(-0.08716, 4);
      expect(rest.forward[2]).toBeCloseTo(-0.08716, 3);
      expect(head.barrelFit!.width * rest.scale).toBeCloseTo(
        0.439 * Math.SQRT1_2,
        2,
      );
      const exposure =
        applyFrame(rest, [0, head.barrelFit!.front, 0])[1] - kheperTip[1];
      expect(exposure).toBeCloseTo(0.488, 2);
    }
  },
  90000,
);
