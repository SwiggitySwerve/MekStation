/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IChoice } from '../gallery/seats';
import type { IRemoval } from '../gallery/types';

import { matchedChestPlate } from '../gallery/chestSeats';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { detailComparison } from '../gallery/registration';
import { readGalleryRoster } from '../gallery/rosters';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { physicalSectionsForBody } from '../mounts/hardpoints';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

it('requires a real clear panel, a separate arm bearing and no measured torso weapon on either side', () => {
  const body = [
    new BoxGeometry(12, 6, 4),
    new BoxGeometry(6, 2, 4).translate(8, 0, 0),
    new BoxGeometry(6, 2, 4).translate(-8, 0, 0),
  ].map((g) => ({
    group: G.Upper,
    material: M.Armor,
    positions: Float32Array.from(g.getAttribute('position').array),
    normals: Float32Array.from(g.getAttribute('normal').array),
    indices: Uint32Array.from(g.getIndex()!.array),
  }));
  const gun = (location: L, center: FrameVec3): IRemoval => ({
    location,
    center,
    rear: false,
    kind: 'shell',
    width: 1,
    height: 1,
    removedTriangles: 1,
    capTriangles: 0,
  });
  const arms = [gun(L.LEFT_ARM, [-9, 1, 0]), gun(L.RIGHT_ARM, [9, 1, 0])];
  for (const sign of [1, -1]) {
    const target: FrameVec3 = [sign * 5, 3, 0],
      shoulder: FrameVec3 = [sign * 8, 1, 0],
      peer: FrameVec3 = [-sign * 5, 3, 0];
    const location = sign < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO;
    const choice: IChoice = {
      score: 1,
      scale: 1,
      forward: [0, 1, 0],
      up: [0, 0, 1],
      sample: {
        at: target,
        group: G.Upper,
        location,
        section: sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO,
        pixel: 1,
        incidence: 1,
      },
    };
    const select = (roots: IRemoval[], list = [choice]) =>
      matchedChestPlate(
        body,
        roots,
        sign < 0 ? shoulder : peer,
        sign < 0 ? peer : shoulder,
        (side) => (side === location ? list : []),
      );
    expect(select(arms)).toBe(choice);
    expect(select(arms, [])).toBeUndefined();
    expect(
      select(arms, [
        { ...choice, sample: { ...choice.sample, at: [5, 2, 0] } },
      ]),
    ).toBeUndefined();
    expect(select([...arms, gun(location, shoulder)])).toBeUndefined();
    expect(
      select(arms.map((r) => ({ ...r, center: [3, 3, 0] }))),
    ).toBeUndefined();
  }
});

itWithModels(
  'keeps both unmarked Sunder torso mounts on matching chest panels through arm loss',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['sunder-sd1-o']);
    const asset = job.body.models.find((m) => m.id === 'sunder-sd1-og')!;
    const recipe = recipes.find((r) =>
      r.models.some((m) => m.id === asset.id),
    )!;
    const entry = recipe.models.find((m) => m.id === asset.id)!;
    const { waist, cockpit, rigid } = {
      ...recipe.treatment,
      ...entry.alignment,
    };
    const geometry = {
      waist,
      cockpit,
      rigid: !!rigid,
      configuration: C.BIPED,
      sections: physicalSectionsForBody(asset.designId!, C.BIPED),
    };
    const { loadout } = await readGalleryRoster(asset.designId!, C.BIPED);
    let reference: ISeatHardpoint[] = [];
    for (const level of ['studio', 'board'] as const) {
      const original = readGalleryLevel(asset, level, directory);
      const { surfaces, removals } = stripGalleryWeapons(
        original,
        geometry,
        loadout,
      );
      const cuts = galleryCutPlan(surfaces, geometry).refined;
      const mesh = stripMesh(surfaces, G.Upper);
      const seats = fitGallerySeats(
        surfaces,
        geometry,
        cuts,
        removals,
        reference,
      );
      const front = (list: ISeatHardpoint[]) =>
        list.filter((s) => s.id === 'lt-front' || s.id === 'rt-front');
      const [left, right] = front(seats).map(seatContact);
      expect(right[0]).toBeCloseTo(-left[0], 3);
      expect(right[1]).toBeCloseTo(left[1], 3);
      expect(right[2]).toBeCloseTo(left[2], 3);
      const after = segmentBodySurfaces(
        surfaces,
        [S.RIGHT_UPPER_ARM, S.LEFT_UPPER_ARM],
        cuts,
      ).surfaces;
      const retained = stripMesh(after, G.Upper);
      for (const [x, y, z] of [left, right]) {
        const part = mesh.shells[frontFace(mesh, undefined, x, z, 1).shell!];
        expect(part.lo[0]).toBeLessThan(0);
        expect(part.hi[0]).toBeGreaterThan(0);
        expect(frontFace(retained, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
      }
      if (reference.length)
        expect(
          detailComparison(front(reference), front(seats)).every(
            (d) => !d.issue,
          ),
        ).toBe(true);
      else {
        const root = {
          ...removals[0],
          location: L.RIGHT_TORSO,
          center: [12.54, 4.207, 43.022] as const,
        };
        const marked = fitGallerySeats(surfaces, geometry, cuts, [
          ...removals,
          root,
        ]);
        const contact = seatContact(marked.find((s) => s.id === 'rt-front')!);
        expect(contact[0]).toBeCloseTo(root.center[0], 1);
      }
      reference = seats;
    }
  },
  60000,
);
