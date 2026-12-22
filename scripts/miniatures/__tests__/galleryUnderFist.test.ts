/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { resolveAmbiguous } from '../gallery/resolveAmbiguous';
import { seatContact } from '../gallery/seats';
import { barrelShells, supported } from '../gallery/stripCandidates';
import { galleryBounds, stripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'neanderthal-ntl-ug';

itWithModels(
  'fits the Neanderthal pulse laser under the curled fist, keeping all four torso mounts',
  async () => {
    const {
      jobs: [job],
      directory,
      recipes,
    } = readGalleryJobs([ref]);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe(ref);
    for (const level of ['studio', 'board'] as const) {
      const { removals, table, stockPlacements, warnings } =
        record.levels[level];
      const arm = removals.filter((r) => r.location === L.LEFT_ARM);
      expect(arm).toHaveLength(1);
      expect(arm[0]).toMatchObject({
        kind: 'shell',
        removedTriangles: level === 'studio' ? 348 : 76,
        capTriangles: 0,
      });
      expect(arm[0].axis?.reach).toBeCloseTo(4.371, 2);
      expect(warnings.some((w) => w.includes('Left Arm:front'))).toBe(false);
      for (const side of [L.LEFT_TORSO, L.RIGHT_TORSO])
        expect(removals.filter((r) => r.location === side)).toHaveLength(2);
      const seat = table.hardpoints.find((s) => s.id === 'la-front')!;
      expect(seat.barrelFit).toBeDefined();
      expect(seat.barrelFit!.estimated).not.toBe(true);
      const { rest } = seat.anchor;
      const tip = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
      const root = seatContact(seat);
      expect(root[0]).toBeCloseTo(-18.161, 2);
      expect(root[1]).toBeCloseTo(11.383, 2);
      expect(root[2]).toBeCloseTo(21.31, 2);
      expect(rest.forward[1]).toBeCloseTo(1, 5);
      expect(rest.up[2]).toBeCloseTo(1, 5);
      expect(tip[1]).toBeCloseTo(15.753, 2);
      expect(seat.barrelFit!.width * rest.scale).toBeCloseTo(1.562, 2);
      expect(
        stockPlacements
          .filter((p) => p.hardpointId === seat.id)
          .map((p) => p.style),
      ).toEqual(['pulse.s3']);
    }
  },
  120000,
);

itWithModels(
  'accounts for each knuckle independently and refuses a disconnected or rival support',
  () => {
    const {
      jobs: [job],
      directory,
    } = readGalleryJobs([ref]);
    const asset = job.body.models.find((m) => m.id === ref)!;
    for (const level of ['studio', 'board'] as const) {
      const source = readGalleryLevel(asset, level, directory);
      const before = surfaceDigest(source);
      const mesh = stripMesh(source, G.Upper);
      const { height } = galleryBounds(source);
      const pieces = mesh.shells
        .filter((s) => s.hi[0] < -12)
        .map(({ id, lo, hi }) => ({
          kind: 'shell' as const,
          shell: id,
          lo,
          hi,
        }));
      const candidates = barrelShells(mesh, pieces, 1, height).flatMap(
        (piece) => supported(mesh, piece, 1, height) ?? [],
      );
      expect(candidates).toHaveLength(level === 'studio' ? 4 : 5);
      const gun = candidates.find((c) => c.hi[2] < 22.1 && c.lo[2] < 21)!;
      const joints = candidates.filter((c) => c !== gun);
      expect(resolveAmbiguous(mesh, [...joints, gun], L.LEFT_ARM, 1)).toBe(gun);
      for (const replacement of [
        gun.support,
        joints[1].support,
        joints[0].shell,
      ]) {
        expect(
          resolveAmbiguous(
            mesh,
            [gun, { ...joints[0], support: replacement }, ...joints.slice(1)],
            L.LEFT_ARM,
            1,
          ),
        ).toBeUndefined();
      }
      expect(
        resolveAmbiguous(mesh, [gun, ...joints.slice(1, 3)], L.LEFT_ARM, 1),
      ).toBeUndefined();
      expect(surfaceDigest(source)).toBe(before);
    }
  },
  60000,
);
