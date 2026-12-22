/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  legChainsForConfiguration,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { detailComparison } from '../gallery/registration';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'keeps each Scarecrow shin mount on its own armor through foot, calf and opposite-leg loss',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['scarecrow-ucu-f4']);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const print = selectGalleryPrint(job, recipes, rosters, directory);
    expect(print.asset.id).toBe('scarecrow-ucu-f4r-hobbled-scarecrow');
    const chains = legChainsForConfiguration(C.BIPED);
    let reference: ISeatHardpoint[] | undefined;
    for (const { strip } of [print.studio, print.board]) {
      const { surfaces: body, removals } = strip;
      const seed = fitGalleryCuts(body, print.geometry);
      const cuts = refineGalleryCuts(body, print.geometry, seed);
      const seats = fitGallerySeats(
        body,
        print.geometry,
        cuts,
        removals,
        reference,
      );
      const mesh = stripMesh(body, G.Lower);
      const losses = new Map(
        chains.flatMap(({ foot, shin, thigh }) =>
          [foot, shin, thigh].map((id) => {
            const { surfaces } = segmentBodySurfaces(
              body,
              sectionSubtree(id, C.BIPED),
              cuts,
            );
            return [id, stripMesh(surfaces, G.Lower)] as const;
          }),
        ),
      );
      for (const [i, chain] of chains.entries()) {
        const seat = seats.find((s) => s.location === chain.location)!;
        expect(seat.section).toBe(chain.shin);
        const [px, py, pz] = seatContact(seat);
        expect(frontFace(mesh, undefined, px, pz, 1).depth).toBeCloseTo(py, 4);
        // Recast the studio ray on the board mesh. Checking only the board
        // seat would accept a move to the ankle to avoid the wrong cut.
        const guide = reference?.find((s) => s.id === seat.id) ?? seat;
        const [x, depth, z] = seatContact(guide);
        const ray = frontFace(mesh, undefined, x, z, 1);
        const y = ray.depth;
        expect(y).toBeCloseTo(depth, 0);
        expect(mesh.materialByTriangle[ray.triangle!]).toBe(M.Armor);
        const support = mesh.shells[ray.shell!];
        // A high point on the shoe is visible in the same projection. The
        // actual supporting shell must be clear of the ground and span the knee.
        expect(support.lo[2]).toBeGreaterThan(0);
        expect(support.hi[2]).toBeGreaterThan(
          cuts.find((c) => c.section === chain.shin)!.plane.point[2],
        );
        const depthAfter = (id: typeof chain.shin) =>
          frontFace(losses.get(id)!, undefined, x, z, 1).depth;
        expect(depthAfter(chain.foot)).toBeCloseTo(y, 4);
        expect(depthAfter(chains[1 - i].shin)).toBeCloseTo(y, 4);
        expect(depthAfter(chains[1 - i].thigh)).toBeCloseTo(y, 4);
        expect(depthAfter(chain.shin)).toBeLessThan(y - 1);
        expect(depthAfter(chain.thigh)).toBeLessThan(y - 1);
      }
      if (reference) {
        const legs = detailComparison(reference, seats).filter((r) =>
          ['ll-front', 'rl-front'].includes(r.id),
        );
        expect(legs).toHaveLength(2);
        for (const leg of legs) {
          expect(leg.issue).toBeUndefined();
          expect(leg.shift).toBeLessThan(0.1);
          expect(leg.scaleRatio).toBe(1);
        }
      }
      reference = seats;
    }
  },
  30000,
);
