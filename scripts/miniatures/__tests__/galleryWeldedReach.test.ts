/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { clearArmShards } from '../gallery/cutsShard';
import { detailComparison } from '../gallery/registration';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { galleryPrintFixture } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 35;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const read = galleryPrintFixture(
  'powerman-sc-xi-loadermech',
  C.BIPED,
  'powerman-standard',
);
function vertices(
  mesh: IStripMesh,
  pick: (x: number, y: number, z: number) => boolean,
) {
  const keys = new Set<string>();
  const p = mesh.positions;
  for (const id of mesh.indices) {
    const x = p[3 * id],
      y = p[3 * id + 1],
      z = p[3 * id + 2];
    if (pick(x, y, z)) keys.add(pointKey(x, y, z));
  }
  return keys;
}

itWithModels(
  'removes the entire inward-reaching loader hand and leaves a single connected upper body at every joint',
  async () => {
    const { studio, board, geometry } = await read();
    let reference: ISeatHardpoint[] | undefined;
    for (const level of [studio, board]) {
      const body = level.strip.surfaces,
        digest = surfaceDigest(body);
      const { refined } = galleryCutPlan(body, geometry);
      const cuts = clearArmShards(body, refined, C.BIPED, level.paired);
      const seats = fitGallerySeats(
        body,
        geometry,
        cuts,
        level.strip.removals,
        reference,
      );
      const pad = seats.find((s) => s.id === 'rt-front')!;
      expect(pad.section).toBe(S.RIGHT_TORSO);
      const shoulder = cuts.find((c) => c.section === S.RIGHT_UPPER_ARM)!;
      const [, y] = seatContact(pad);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(shoulder.plane.point[1]);
      expect(pad.anchor.rest.forward[0]).toBe(0);
      expect(pad.anchor.rest.forward[2]).toBeGreaterThan(0);
      if (reference) {
        const fit = detailComparison(reference, seats).find(
          (r) => r.id === pad.id,
        )!;
        expect(fit.issue).toBeUndefined();
        expect(fit.shift).toBeLessThan(0.1);
      }
      reference = seats;
      const gun = meshTree(
        seatHardware(
          pad,
          ['ppc.s2'],
          level === studio ? MountLevel.Studio : MountLevel.Board,
          SIZING,
        ).weapons[0],
      );
      const before = stripMesh(body, G.Upper);
      expect(before.shells).toHaveLength(1);
      const bands = [
        vertices(before, (x, y) => x > 0 && y > 19),
        vertices(before, (x, y) => x > 0 && y > 12 && y < 13),
        vertices(before, (x, y) => x > 0 && y > 8 && y < 9),
      ];
      const keep = vertices(before, (x, y) => x < 0 || (x < 4 && y < 3));
      expect(bands.every((b) => b.size > 0)).toBe(true);
      let previous = 0;
      for (const [i, section] of [
        S.RIGHT_HAND,
        S.RIGHT_FOREARM,
        S.RIGHT_UPPER_ARM,
        S.RIGHT_TORSO,
      ].entries()) {
        const lost = sectionSubtree(section, C.BIPED);
        const result = segmentBodySurfaces(body, lost, cuts);
        const after = stripMesh(result.surfaces, G.Upper);
        expect(
          crosses(
            gun,
            meshTree(result.surfaces.filter((s) => s.group === G.Upper)),
          ),
        ).toBe(section !== S.RIGHT_TORSO);
        expect(after.shells.length).toBe(1);
        expect(result.removedTriangles).toBeGreaterThan(previous);
        previous = result.removedTriangles;
        expect(
          countOpenSeams(
            body,
            result.surfaces,
            cuts.filter((c) => lost.includes(c.section)),
          ),
        ).toBe(0);
        const survivors = vertices(after, () => true);
        expect([...keep].every((k) => survivors.has(k))).toBe(true);
        for (const [j, band] of bands.entries()) {
          const retained = j > i;
          expect([...band].every((k) => survivors.has(k) === retained)).toBe(
            true,
          );
        }
        expect(
          body
            .filter((s) => s.group === G.Lower)
            .every((s) => result.surfaces.includes(s)),
        ).toBe(true);
      }
      expect(surfaceDigest(body)).toBe(digest);
    }
  },
  45000,
);
