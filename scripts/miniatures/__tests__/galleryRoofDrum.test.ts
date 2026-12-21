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
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { roofDrum } from '../gallery/roofDrum';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { galleryBounds, galleryEyes, stripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'retains the Uziel roof and cockpit around exactly six removable center-torso bores',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['uziel-uzl-2s']);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const choice = selectGalleryPrint(job, recipes, rosters, directory);
    expect(choice.asset.id).toBe('uziel-uzl-2s');
    const rack = rosters
      .get(choice.stockId)!
      .loadout.find((m) => m.location === L.CENTER_TORSO)!;
    expect(choice.score.paired).toBe(5);
    for (const level of ['studio', 'board'] as const) {
      const { original, strip, paired } = choice[level];
      const root = paired.find((r) => r.location === L.CENTER_TORSO)!;
      expect(root).toMatchObject({ kind: 'wells', openings: 6 });
      const face = root.face!;
      expect(face.wells).toHaveLength(6);
      expect(face.width).toBeCloseTo(5.916, 2);
      expect(root.reach).toBeCloseTo(0.488, 2);
      const glass = (parts: typeof original) =>
        surfaceDigest(parts.filter((s) => s.material === M.Eye));
      expect(glass(strip.surfaces)).toBe(glass(original));
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      const { eye } = galleryEyes(original, G.Upper);
      const [x, y, z] = root.center;
      expect(z - face.height / 2).toBeGreaterThan(eye.hi[2]);
      expect(y + root.reach!).toBeLessThan(eye.lo[1]);
      const { height } = galleryBounds(original);
      expect(
        roofDrum(before, height, { ...eye, hi: [eye.hi[0], eye.hi[1], z] }),
      ).toBeUndefined();
      for (const w of face.wells!) {
        const [u, , v] = applyFrame(face.frame, [w.x, 0, w.z]);
        expect(frontFace(before, undefined, u, v, 1).depth).toBeLessThan(
          y - 0.4,
        );
        expect(frontFace(after, undefined, u, v, 1).depth).toBeCloseTo(y, 4);
      }
      const shroud = Array.from({ length: 8 }, (_, i) => {
        const angle = (i * Math.PI) / 4;
        const u = x + 3.23 * Math.cos(angle),
          v = z + 3.23 * Math.sin(angle);
        const old = frontFace(before, undefined, u, v, 1).depth;
        expect(frontFace(after, undefined, u, v, 1).depth).toBeCloseTo(old, 10);
        return old;
      });
      expect(Math.max(...shroud)).toBeGreaterThan(y + root.reach!);
      for (const location of [L.HEAD, L.LEFT_TORSO, L.CENTER_TORSO]) {
        const result = stripGalleryWeapons(original, choice.geometry, [
          rack,
          { ...rack, instanceId: 'rival', location },
        ]);
        expect(result.removals.some((r) => r.location === L.CENTER_TORSO)).toBe(
          false,
        );
      }
    }
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 5,
      registration: true,
      sections: true,
    });
    for (const level of ['studio', 'board'] as const) {
      const row = record.levels[level];
      const seat = row.table.hardpoints.find(
        (s) => s.podFace?.profile?.wells?.length === 6,
      );
      expect(seat?.location).toBe(L.CENTER_TORSO);
      const { strip, paired } = choice[level];
      const [x, y, z] = paired.find(
        (r) => r.location === L.CENTER_TORSO,
      )!.center;
      for (const side of [S.HEAD, S.LEFT_TORSO, S.RIGHT_TORSO]) {
        const lost = segmentBodySurfaces(
          strip.surfaces,
          sectionSubtree(side, record.configuration),
          row.table.sectionCuts!,
        ).surfaces;
        expect(
          frontFace(stripMesh(lost, G.Upper), undefined, x, z, 1).depth,
        ).toBeCloseTo(y, 4);
      }
    }
  },
  120000,
);
