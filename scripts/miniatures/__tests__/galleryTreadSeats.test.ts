/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  legChainsForConfiguration,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 55;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// Front-view points on the continuous tread below each axle, measured
// independently on the two artist prints. Neither belt carries a gun.
for (const [id, beltX, beltZ] of [
  ['arion-unknown', 11.8, 8.5],
  ['cyllaros-unknown', 10.4, 10.1],
  ['harpagos-unknown', 16.1, 8.9],
] as const) {
  itWithModels(
    `keeps ${id} custom mounts on separate brackets above the moving belts`,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const { record } = await prepareBody(job, recipes, directory, false);
      const print = await galleryPrintFixture(id, C.QUADVEE)();
      expect(record.approved).toBe(false);
      expect(record.checks).toMatchObject({
        custom: true,
        sections: true,
        registration: true,
      });
      for (const level of ['studio', 'board'] as const) {
        const { table, customLoadout, stockPlacements, surfaceHash } =
          record.levels[level];
        const bodySurfaces = print[level].strip.surfaces;
        expect(surfaceDigest(bodySurfaces)).toBe(surfaceHash);
        const source = {
          tonnage: TONNAGE,
          assetId: print.asset.id,
          bodySurfaces,
          level,
          table,
          loadout: customLoadout,
        };
        const fitted = assembleCustomMount(source);
        const mesh = stripMesh(bodySurfaces, G.Lower);
        for (const { location, thigh, shin } of legChainsForConfiguration(
          C.QUADVEE,
        )) {
          if (location !== L.FRONT_LEFT_LEG && location !== L.FRONT_RIGHT_LEG)
            continue;
          const sign = location === L.FRONT_LEFT_LEG ? -1 : 1;
          const seat = table.hardpoints.find((s) => s.location === location)!;
          const [x, y, z] = seatContact(seat);
          const belt = frontFace(mesh, undefined, sign * beltX, beltZ, 1);
          const contact = frontFace(mesh, undefined, x, z, 1);
          expect(belt.shell).toBeDefined();
          expect(contact.shell).toBeDefined();
          expect(contact.shell).not.toBe(belt.shell);
          expect(contact.depth).toBeCloseTo(y, 3);
          const bracket = mesh.shells[contact.shell!];
          expect(bracket.lo[2]).toBeGreaterThan(beltZ);
          expect(bracket.lo[1]).toBeGreaterThan(0);
          expect(x * sign).toBeGreaterThan(0);
          expect(seat.section).toBe(thigh);
          expect(seat.customOnly).toBe(true);
          expect(stockPlacements.some((p) => p.hardpointId === seat.id)).toBe(
            false,
          );
          expect(
            fitted.placements.filter((p) => p.hardpointId === seat.id),
          ).toHaveLength(1);
          const loss = (which: typeof thigh) =>
            assembleCustomMount({
              ...source,
              omittedSections: sectionSubtree(which, C.QUADVEE),
            }).placements;
          expect(loss(shin)).toEqual(fitted.placements);
          expect(loss(thigh)).toEqual(
            fitted.placements.filter((p) => p.hardpointId !== seat.id),
          );
          // The leg itself must lose its axle bracket. Removing only the
          // equipment entry can leave the bracket on the wrong side of a hip.
          const depthAfter = (root: typeof thigh) => {
            const { surfaces } = segmentBodySurfaces(
              bodySurfaces,
              sectionSubtree(root, C.QUADVEE),
              table.sectionCuts,
            );
            return frontFace(stripMesh(surfaces, G.Lower), undefined, x, z, 1)
              .depth;
          };
          expect(depthAfter(shin)).toBeCloseTo(y, 3);
          expect(depthAfter(thigh)).toBeLessThan(y - 0.1);
        }
      }
    },
    90000,
  );
}
