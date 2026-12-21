/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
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

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { quadCrown } from '../gallery/quadCrown';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  StripEdits,
} from '../gallery/stripMesh';
import { checkedGalleryUnit } from '../mounts/hardpoints';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'recovers the Cyllaros tilted center launcher and both partially enclosed upper guns without taking any visor armor',
  async () => {
    const id = 'cyllaros-unknown';
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { configuration } = checkedGalleryUnit(id);
    const roster = await readGalleryRoster(id, configuration);
    const choice = selectGalleryPrint(
      job,
      recipes,
      new Map([[id, roster]]),
      directory,
    );
    expect(choice.score.identified).toBe(false);
    expect(choice.score.paired).toBe(5);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 5,
      sections: true,
      registration: true,
      custom: true,
    });
    const rack = roster.loadout.find((m) => m.location === L.CENTER_TORSO)!;
    for (const level of ['studio', 'board'] as const) {
      const { original, strip, paired } = choice[level];
      expect(strip.warnings).toEqual([]);
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      const { eye } = galleryEyes(original, G.Upper);
      const glass = (parts: typeof original) =>
        surfaceDigest(parts.filter((s) => s.material === M.Eye));
      expect(glass(strip.surfaces)).toBe(glass(original));
      const root = paired.find((r) => r.location === L.CENTER_TORSO)!;
      expect(root).toMatchObject({
        kind: 'shell',
        openings: 15,
        capTriangles: 0,
      });
      const face = root.face!;
      expect(face.wells).toHaveLength(15);
      expect(face.width).toBeCloseTo(7.464, 2);
      expect(face.height).toBeCloseTo(4.479, 2);
      expect(face.frame.forward[2]).toBeCloseTo(Math.sin(Math.PI / 18), 3);
      const [x, y, z] = root.center;
      expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(y, 4);
      const table = record.levels[level].table;
      const headLost = stripMesh(
        segmentBodySurfaces(
          strip.surfaces,
          sectionSubtree(S.HEAD, configuration),
          table.sectionCuts!,
        ).surfaces,
        G.Upper,
      );
      expect(frontFace(headLost, undefined, x, z, 1).depth).toBeCloseTo(y, 4);
      expect(
        table.hardpoints.find((s) => s.location === L.CENTER_TORSO && s.podFace)
          ?.podFace?.profile?.wells,
      ).toHaveLength(15);
      for (const w of face.wells!) {
        const [u, lip, v] = applyFrame(face.frame, [w.x, 0, w.z]);
        expect(v).toBeGreaterThan(eye.hi[2]);
        expect(lip).toBeLessThan(eye.lo[1]);
        const floor = frontFace(before, undefined, u, v, 1);
        const backing = frontFace(after, undefined, u, v, 1);
        expect(frontFace(headLost, undefined, u, v, 1).depth).toBeCloseTo(
          backing.depth,
          4,
        );
        expect(lip - floor.depth).toBeGreaterThan(0.5);
        expect(floor.depth - backing.depth).toBeGreaterThan(0.2);
        expect(backing.shell).toBe(frontFace(after, undefined, x, z, 1).shell);
      }
      expect(after.shells.some((s) => s.triangles.length < 3)).toBe(false);
      const top = paired.find((r) => r.location === L.RIGHT_TORSO && r.axis)!;
      const protectedTip = frontFace(
        before,
        undefined,
        top.center[0],
        top.center[2],
        1,
      ).triangle!;
      expect(protectedTip).toBeDefined();
      const protectedMesh = {
        ...before,
        protectedFaces: new Set([...before.protectedFaces, protectedTip]),
      };
      const edits = new StripEdits(protectedMesh);
      const lower = strip.removals.filter(
        (r) => r.axis && r.center[2] < top.center[2] - 0.1,
      );
      expect(lower).toHaveLength(2);
      expect(
        quadCrown(
          protectedMesh,
          edits,
          eye,
          galleryBounds(original).height,
          15,
          lower,
        ),
      ).toEqual([]);
      expect(edits.apply(original)).toBe(original);
      for (const [location, part] of [
        [L.LEFT_TORSO, S.LEFT_TORSO],
        [L.RIGHT_TORSO, S.RIGHT_TORSO],
      ] as const) {
        const guns = paired
          .filter((r) => r.location === location)
          .sort((a, b) => a.center[2] - b.center[2]);
        expect(guns).toHaveLength(2);
        const [low, high] = guns;
        expect(high.center[0]).toBeCloseTo(low.center[0], 2);
        expect(high.reach).toBeCloseTo(0.591, 2);
        expect(high.axis?.frame.forward[1]).toBeGreaterThan(0.99);
        expect(
          table.hardpoints.filter(
            (s) => s.location === location && s.barrelFit,
          ),
        ).toHaveLength(2);
        const damaged = stripMesh(
          segmentBodySurfaces(
            strip.surfaces,
            sectionSubtree(part, configuration),
            table.sectionCuts!,
          ).surfaces,
          G.Upper,
        );
        expect(frontFace(damaged, undefined, x, z, 1).depth).toBeCloseTo(y, 4);
        for (const gun of guns) {
          const [u, d, v] = gun.center;
          expect(frontFace(before, undefined, u, v, 1).depth).toBeGreaterThan(
            d,
          );
          expect(frontFace(after, undefined, u, v, 1).depth).toBeCloseTo(d, 4);
          expect(frontFace(damaged, undefined, u, v, 1).shell).toBeUndefined();
          expect(frontFace(damaged, undefined, -u, v, 1).depth).toBeCloseTo(
            d,
            4,
          );
        }
      }
      const contested = stripGalleryWeapons(original, choice.geometry, [
        ...roster.loadout,
        { ...rack, instanceId: 'rival', location: L.HEAD },
      ]);
      expect(
        contested.removals.some((r) => r.location === L.CENTER_TORSO),
      ).toBe(false);
    }
  },
  120000,
);
