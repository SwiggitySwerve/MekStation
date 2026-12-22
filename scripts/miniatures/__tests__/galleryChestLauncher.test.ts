/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { registerTorsoAttachments } from '../gallery/cutsAttachments';
import { fitPodFaces } from '../gallery/pods';
import { repairFragments } from '../gallery/repairFragments';
import { fitGallerySeats } from '../gallery/seats';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { galleryEyes, stripMesh, StripEdits } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const load = galleryPrintFixture('shrike-unknown');

itWithModels(
  'keeps the full two-by-five chest rack below the visor when the Shrike loses its head',
  async () => {
    const print = await load();
    const { geometry } = print;
    for (const { strip, paired, cutPlan } of [print.studio, print.board]) {
      const { refined } = cutPlan ?? galleryCutPlan(strip.surfaces, geometry);
      const { surfaces, cuts } = repairFragments(
        strip.surfaces,
        refined,
        C.BIPED,
      )!;
      const head = cuts.find((c) => c.section === S.HEAD)!;
      const root = paired.find((p) => p.location === L.CENTER_TORSO)!;
      const { face } = root;
      expect(face?.wells).toHaveLength(10);
      const top = Math.max(
        ...face!.outline.map(([x, z]) => applyFrame(face!.frame, [x, 0, z])[2]),
      );
      expect(head.bounds!.lo[2]).toBeLessThan(top);
      const attachments = registerTorsoAttachments(
        surfaces,
        cuts,
        paired,
        C.BIPED,
      );
      const adjusted = attachments.find((c) => c.section === S.HEAD)!;
      expect(adjusted.bounds!.lo[2]).toBeGreaterThan(top);
      expect(adjusted.bounds!.lo[2]).toBeLessThan(
        galleryEyes(surfaces, G.Upper).eye.lo[2],
      );
      const loss = segmentBodySurfaces(surfaces, [S.HEAD], attachments);
      expect(galleryEyes(loss.surfaces, G.Upper).eye.has).toBe(false);
      expect(countOpenSeams(surfaces, loss.surfaces, [adjusted])).toBe(0);
      const before = stripMesh(surfaces, G.Upper),
        after = stripMesh(loss.surfaces, G.Upper);
      const seats = fitGallerySeats(
        surfaces,
        geometry,
        attachments,
        strip.removals,
      );
      const seat = fitPodFaces(
        surfaces,
        geometry,
        attachments,
        paired,
        seats,
      ).find((s) => s.id === 'ct-front')!;
      const pod = seat.podFace!;
      expect(pod.profile?.wells).toHaveLength(10);
      expect(pod.width * seat.anchor.rest.scale).toBeCloseTo(2.58183, 3);
      expect(pod.height * seat.anchor.rest.scale).toBeCloseTo(6.45457, 3);
      for (const [i, w] of face!.wells!.entries()) {
        const target = applyFrame(face!.frame, [w.x, 0, w.z]);
        const now = pod.profile!.wells![i];
        const point = applyFrame(seat.anchor.rest, [now.x, pod.front, now.z]);
        point.forEach((v, k) => expect(v).toBeCloseTo(target[k], 6));
        const depth = (mesh: typeof before) =>
          frontFace(mesh, undefined, target[0], target[2], 1).depth;
        expect(depth(after)).toBeCloseTo(depth(before), 5);
      }
      for (const changed of [
        [{ ...root, rear: true }],
        [{ ...root, center: [0, 0, root.center[2]] as const }],
        [{ ...root, openings: 9 }],
        [root, root],
      ]) {
        const guarded = registerTorsoAttachments(
          surfaces,
          cuts,
          changed,
          C.BIPED,
        );
        expect(guarded.find((c) => c.section === S.HEAD)).toBe(head);
      }
    }
  },
  90000,
);

itWithModels(
  'finds the mirrored front lenses alongside the rack and only removes the damaged side',
  async () => {
    const { studio, board, geometry } = await load();
    for (const [detail, { strip, paired, cutPlan }] of [
      studio,
      board,
    ].entries()) {
      const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
      const lenses = sides.map((loc) => paired.find((p) => p.location === loc));
      expect(lenses.map((p) => p?.removedTriangles)).toEqual(
        detail ? [30, 34] : [182, 184],
      );
      const { refined } = cutPlan ?? galleryCutPlan(strip.surfaces, geometry);
      const { surfaces, cuts } = repairFragments(
        strip.surfaces,
        refined,
        C.BIPED,
      )!;
      const adjusted = registerTorsoCollars(surfaces, cuts, paired, C.BIPED);
      const mesh = stripMesh(surfaces, G.Upper);
      for (const [i, side] of [S.LEFT_TORSO, S.RIGHT_TORSO].entries()) {
        const { axis } = lenses[i]!;
        expect(axis!.width).toBeCloseTo(1.29091, 4);
        expect(axis!.reach).toBeCloseTo(1, 4);
        expect(axis!.frame.origin[0]).toBeCloseTo([-4.35265, 4.36111][i], 4);
        const omitted = sectionSubtree(side, C.BIPED);
        const active = adjusted.filter((c) => omitted.includes(c.section));
        const loss = segmentBodySurfaces(surfaces, omitted, active).surfaces;
        expect(countOpenSeams(surfaces, loss, active)).toBe(0);
        const rest = stripMesh(loss, G.Upper);
        for (const root of [
          lenses[0]!,
          lenses[1]!,
          paired.find((p) => p.location === L.CENTER_TORSO)!,
        ]) {
          const [x, , z] = root.center;
          const depth = (body: typeof mesh) =>
            frontFace(body, undefined, x, z, 1).depth;
          if (root.location === sides[i])
            expect(depth(rest)).toBeLessThan(depth(mesh) - root.width / 4);
          else expect(depth(rest)).toBeCloseTo(depth(mesh), 5);
        }
      }
    }
  },
  90000,
);

itWithModels(
  'rejects an incomplete or conflicting pair, even with a valid center rack',
  async () => {
    const { board, stock, geometry } = await load();
    const { loadout } = stock.find((s) => s.id === 'shrike-2')!.roster;
    const left = loadout.find((m) => m.location === L.LEFT_TORSO)!;
    const ppc = stock
      .find((s) => s.id === 'shrike-3')!
      .roster.loadout.find((m) => m.location === L.LEFT_ARM)!;
    const mesh = stripMesh(board.original, G.Upper);
    const removed = new StripEdits(mesh);
    const shell = frontFace(mesh, undefined, -4.35, 30.88, 1).shell!;
    expect(removed.remove(mesh.shells[shell].triangles)).toBe(true);
    for (const [body, roster] of [
      [removed.apply(board.original), loadout],
      [board.original, loadout.filter((m) => m !== left)],
      [
        board.original,
        loadout.map((m) =>
          m === left ? { ...ppc, location: left.location } : m,
        ),
      ],
    ] as const) {
      const { removals } = stripGalleryWeapons(body, geometry, roster);
      expect(removals.some((r) => r.location === L.CENTER_TORSO)).toBe(true);
      expect(
        removals.some(
          (r) => r.location === L.RIGHT_TORSO || r.location === L.LEFT_TORSO,
        ),
      ).toBe(false);
    }
  },
  30000,
);
