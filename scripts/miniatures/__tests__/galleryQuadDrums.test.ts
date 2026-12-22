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
import { quadDrums } from '../gallery/quadDrums';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import {
  StripEdits,
  galleryBounds,
  galleryEyes,
  stripMesh,
} from '../gallery/stripMesh';
import { checkedGalleryUnit } from '../mounts/hardpoints';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'takes only a mirrored pair of four-bore cartridges from the Arion, keeping both retainers and independent flank damage',
  async () => {
    const id = 'arion-unknown';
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
    expect(choice.score.paired).toBe(3);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 3,
      geometry: false,
      registration: true,
      sections: true,
    });
    for (const level of ['studio', 'board'] as const) {
      const { original, strip, paired } = choice[level];
      const table = record.levels[level].table;
      const rack = (location: L) =>
        paired.find((r) => r.location === location)!;
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      const glass = (parts: typeof original) =>
        surfaceDigest(parts.filter((s) => s.material === M.Eye));
      expect(glass(strip.surfaces)).toBe(glass(original));
      expect(after.shells.length).toBe(before.shells.length - 3);
      for (const [location, section] of [
        [L.LEFT_TORSO, S.LEFT_TORSO],
        [L.RIGHT_TORSO, S.RIGHT_TORSO],
      ] as const) {
        const root = rack(location);
        expect(root).toMatchObject({
          kind: 'shell',
          openings: 4,
          capTriangles: 0,
        });
        expect(root.face?.wells).toHaveLength(4);
        expect(
          table.hardpoints.find((s) => s.location === location && s.podFace)
            ?.podFace?.profile?.wells,
        ).toHaveLength(4);
        const [x, y, z] = root.center;
        expect(y).toBeCloseTo(3.1084, 3);
        for (const w of root.face!.wells!) {
          const [u, , v] = applyFrame(root.face!.frame, [w.x, 0, w.z]);
          expect(frontFace(before, undefined, u, v, 1).depth).toBeGreaterThan(
            y,
          );
          expect(frontFace(after, undefined, u, v, 1).depth).toBeCloseTo(y, 4);
          expect(frontFace(after, undefined, u, v, -1).depth).toBeCloseTo(
            4.7737,
            3,
          );
        }
        const lost = segmentBodySurfaces(
          strip.surfaces,
          sectionSubtree(section, configuration),
          table.sectionCuts!,
        ).surfaces;
        const damaged = stripMesh(lost, G.Upper);
        expect(frontFace(damaged, undefined, x, z, 1).shell).toBeUndefined();
        expect(frontFace(damaged, undefined, -x, z, 1).depth).toBeCloseTo(y, 4);
        const single = stripGalleryWeapons(
          original,
          choice.geometry,
          roster.loadout.filter((w) => w.location !== location),
        );
        expect(single.removals.some((r) => r.openings)).toBe(false);
        const protectedFaces = new Set(before.protectedFaces);
        protectedFaces.add(frontFace(before, undefined, x, z, 1).triangle!);
        const guarded = { ...before, protectedFaces };
        const edits = new StripEdits(guarded);
        const { height } = galleryBounds(original),
          { eye } = galleryEyes(original, G.Upper);
        expect(
          quadDrums(
            guarded,
            edits,
            eye,
            height,
            (p) => p.hi[0] < 0,
            (p) => p.lo[0] > 0,
          ),
        ).toEqual([]);
        expect(surfaceDigest(edits.apply(original))).toBe(
          surfaceDigest(original),
        );
      }
    }
  },
  100000,
);
