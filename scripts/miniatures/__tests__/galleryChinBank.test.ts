/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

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

import { chinBank } from '../gallery/chinBank';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { galleryBounds, galleryEyes, stripMesh } from '../gallery/stripMesh';
import { checkedGalleryUnit } from '../mounts/hardpoints';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'closes the curved Duan Gung chin bank outward at all ten bores and preserves the cockpit',
  async () => {
    const id = 'duan-gung-d9-g9';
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
    expect(choice.asset.id).toBe('duan-gung-short-bow');
    const rack = roster.loadout.find((w) => w.location === L.CENTER_TORSO)!;
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    for (const level of ['studio', 'board'] as const) {
      const { original, strip, paired } = choice[level];
      const root = paired.find((r) => r.location === L.CENTER_TORSO);
      expect(root).toMatchObject({ kind: 'wells', openings: 10 });
      const face = root!.face!;
      expect(face.wells).toHaveLength(10);
      const glass = (parts: typeof original) =>
        surfaceDigest(parts.filter((s) => s.material === M.Eye));
      expect(glass(strip.surfaces)).toBe(glass(original));
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      const { eye } = galleryEyes(original, G.Upper);
      const [x, y, z] = root!.center;
      expect(root!.width).toBeCloseTo(5.792, 2);
      expect(root!.height).toBeCloseTo(3.2625, 2);
      expect(z + face.height / 2).toBeLessThan(eye.lo[2]);
      expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(y, 4);
      const table = record.levels[level].table;
      expect(
        table.hardpoints.find((s) => s.location === L.CENTER_TORSO && s.podFace)
          ?.podFace?.profile?.wells,
      ).toHaveLength(10);
      const lost = segmentBodySurfaces(
        strip.surfaces,
        sectionSubtree(S.HEAD, configuration),
        table.sectionCuts!,
      ).surfaces;
      const damaged = stripMesh(lost, G.Upper);
      for (const w of face.wells!) {
        const [u, , v] = applyFrame(face.frame, [w.x, 0, w.z]);
        const prior = frontFace(before, undefined, u, v, 1),
          cap = frontFace(after, undefined, u, v, 1);
        expect(cap.depth - prior.depth).toBeGreaterThan(0.15);
        expect(cap.depth).toBeCloseTo(y, 4);
        expect(face.frame.origin[1] - cap.depth).toBeCloseTo(root!.reach!, 4);
        const [a, b, c] = [0, 1, 2].map((j) =>
          new Vector3().fromArray(
            after.positions,
            3 * after.indices[3 * cap.triangle! + j],
          ),
        );
        expect(b.sub(a).cross(c.sub(a)).normalize().y).toBeGreaterThan(0.85);
        expect(frontFace(damaged, undefined, u, v, 1).depth).toBeCloseTo(
          cap.depth,
          4,
        );
      }
      const rival = stripGalleryWeapons(original, choice.geometry, [
        rack,
        { ...rack, instanceId: 'rival', location: L.HEAD },
      ]);
      expect(rival.removals.some((r) => r.openings)).toBe(false);
      const { height } = galleryBounds(original);
      expect(chinBank(before, height, eye, () => false)).toBeUndefined();
      const protectedFaces = new Set(before.protectedFaces);
      protectedFaces.add(frontFace(before, undefined, x, z, 1).triangle!);
      expect(
        chinBank({ ...before, protectedFaces }, height, eye, () => true),
      ).toBeUndefined();
    }
  },
  120000,
);
