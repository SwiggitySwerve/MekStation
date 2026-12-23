/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedArmOptics } from '../gallery/pairedArmOptics';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { checkedGalleryUnit } from '../mounts/hardpoints';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

describe('unlabeled stacked arm optics', () => {
  itWithModels(
    'requires two exposed studio lenses and independent survivors on both board ends',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['urbanmech-um-r60']);
      const id = job.body.referenceId;
      const roster = await readGalleryRoster(
        id,
        checkedGalleryUnit(id).configuration,
      );
      const choice = selectGalleryPrint(
        job,
        recipes,
        new Map([[id, roster]]),
        directory,
      );
      const { studio, board, stock } = choice;
      const digest = (level: typeof board) =>
        surfaceDigest(level.strip.surfaces);
      const before = [digest(studio), digest(board)];
      const preview = pairedArmOptics(choice)!;
      expect(preview.optic.location).toBe(L.LEFT_ARM);
      for (const level of [MountLevel.Studio, MountLevel.Board]) {
        const original = choice[level];
        const result = preview[level];
        expect(result.strip.removals).toBe(original.strip.removals);
        expect(result.paired).toBe(original.paired);
        expect(digest(result)).not.toBe(digest(original));
        const mesh = stripMesh(result.strip.surfaces, G.Upper);
        for (const z of [34.79, 35.8, 36.65]) {
          const hit = frontFace(mesh, undefined, -12.778, z, 1);
          expect(mesh.materialByTriangle[hit.triangle!]).toBe(M.Frame);
          expect(hit.depth).toBeCloseTo(7.05, 1);
        }
      }
      const { status } = stock[0];
      const laser = status.weapons.find((w) => w.location === L.LEFT_ARM)!;
      expect(
        pairedArmOptics({
          ...choice,
          stock: [
            {
              ...stock[0],
              status: {
                ...status,
                weapons: [...status.weapons, laser],
              },
            },
          ],
        }),
      ).toBeUndefined();
      expect(
        pairedArmOptics({
          ...choice,
          asset: { ...choice.asset, designId: id },
        }),
      ).toBeUndefined();
      const blocker = new BoxGeometry(0.25, 0.35, 0.25).translate(
        -12.778,
        8.9,
        34.79,
      );
      const obstruction: IMiniatureSurface = {
        group: G.Upper,
        material: M.Armor,
        indices: Uint32Array.from(blocker.getIndex()!.array),
        positions: Float32Array.from(blocker.getAttribute('position').array),
        normals: Float32Array.from(blocker.getAttribute('normal').array),
      };
      for (const level of [MountLevel.Studio, MountLevel.Board]) {
        const { strip } = choice[level];
        const edits = [
          [...strip.surfaces, obstruction],
          strip.surfaces.map((s) =>
            s.material === M.Weapon ? { ...s, material: M.Glint } : s,
          ),
          strip.surfaces.map((s) => {
            const positions = s.positions.slice();
            for (let i = 0; i < positions.length; i += 3)
              if (
                positions[i] < -12 &&
                positions[i + 1] > 7.73 &&
                positions[i + 2] < 35.15
              )
                positions[i] += 0.18;
            return { ...s, positions };
          }),
        ];
        for (const surfaces of edits)
          expect(
            pairedArmOptics({
              ...choice,
              [level]: {
                ...choice[level],
                strip: { ...strip, surfaces },
              },
            }),
          ).toBeUndefined();
      }
      expect([digest(studio), digest(board)]).toEqual(before);
    },
    90000,
  );

  itWithModels(
    'seats the UrbanMech laser in the upper printed lens without confirming one gun from two lenses',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['urbanmech-um-r60']);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe('urbanmech-metro-1');
      expect(record.approved).toBe(false);
      expect(record.selection).toMatchObject({
        identified: false,
        paired: 1,
        requested: 2,
      });
      expect(record.checks).toMatchObject({
        removals: false,
        geometry: false,
        sections: true,
        registration: true,
        custom: true,
      });
      expect(record.variants).toHaveLength(16);
      await expectListedGaps(record);
      for (const level of [MountLevel.Studio, MountLevel.Board]) {
        const { table, warnings, removals, stockPlacements } =
          record.levels[level];
        expect(removals.map((r) => r.location)).toEqual([L.RIGHT_ARM]);
        expect(warnings).toContain('strip-unresolved:Left Arm:front:0/1');
        expect(record.review).toContain(
          level + ':source-arm-optics:Left Arm:2/1',
        );
        const tips = record.levels[level].armOptic!.studioTips;
        expect(tips[0][2]).toBeCloseTo(36.651, 2);
        expect(tips[1][2]).toBeCloseTo(34.789, 2);
        const seat = table.hardpoints.find((s) => s.id === 'la-front')!;
        expect(seat.barrelFit?.estimated).toBe(true);
        const [x, y, z] = seatContact(seat);
        expect(x).toBeCloseTo(-12.778, 2);
        expect(y).toBeCloseTo(7.05, 1);
        // Owner ruling 2026-12-20: the upper of the two identical lenses
        // (centre z 36.61, 1.73 high), not the divider at z 35.8.
        expect(z).toBeCloseTo(36.746, 2);
        expect(Math.abs(z - 36.61)).toBeLessThan(1.726 / 2);
        expect(
          stockPlacements.filter((p) => p.hardpointId === seat.id),
        ).toHaveLength(1);
        const fit = record.alignment.find(
          (a) => a.level === level && a.seat === seat.id,
        )!;
        expect(fit.pitch).toBeCloseTo(-5.625, 2);
        expect(fit.yaw).toBeCloseTo(0, 2);
        const { width } = gunExtents('laser.s1', level, {
          tonnage: job.body.tonnage,
          chassisId: table.chassisId,
        });
        expect(fit.width).toBeCloseTo(width, 2);
        // The lens stands out further than half its face, so it is no flush
        // lens. The laser ends where the print did, from the trimmed face.
        const face = seat.barrelFit!;
        expect(face.front - HEEL_INSET).toBeGreaterThan(
          Math.min(face.width, face.height) / 2,
        );
        expect(fit.depth).toBeCloseTo(
          (face.front - HEEL_INSET) * seat.anchor.rest.scale,
          2,
        );
        expect(fit.issue).toBe('Original axis unmeasured');
      }
    },
    90000,
  );
});
