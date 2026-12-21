/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { seatContact } from '../gallery/seats';
import { recoverShinDisc } from '../gallery/shinDisc';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { shellWitness } from '../gallery/stripShellGeometry';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'recovers the closed Shugenja B-Pod at the left shin, leaving the other disc on its own leg',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['shugenja-sja-7d']);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record.modelId).toBe('shugenja-sja-8h');
    expect(record.checks).toMatchObject({
      requested: 5,
      paired: 5,
      sections: true,
      custom: true,
      registration: true,
    });
    expect(record.variants.filter((v) => v.clear)).toHaveLength(2);
    expect(record.approved).toBe(false);
    const asset = job.body.models.find((m) => m.id === record.modelId)!;
    const print = await galleryPrintFixture(job.body.referenceId)();
    for (const level of ['studio', 'board'] as const) {
      const original = readGalleryLevel(asset, level, directory);
      const mesh = stripMesh(original, G.Lower);
      const [left, right] = mesh.shells.slice(-2);
      expect(left.hi[0]).toBeLessThan(0);
      expect(right.lo[0]).toBeGreaterThan(0);
      const edit = new StripEdits(mesh);
      expect(edit.remove([...left.triangles])).toBe(true);
      const current = record.levels[level];
      const stripped = print[level].strip.surfaces;
      expect(surfaceDigest(stripped)).toBe(current.surfaceHash);
      expect(surfaceDigest(stripped.filter((s) => s.group === G.Lower))).toBe(
        surfaceDigest(edit.apply(original).filter((s) => s.group === G.Lower)),
      );
      const seat = current.table.hardpoints.find((s) => s.id === 'll-front')!;
      const root = current.removals.find((q) => q.location === L.LEFT_LEG)!;
      expect(root.stockPiece).toMatchObject({
        shells: [shellWitness(left)],
        style: 'rocket.grenade.s1',
      });
      expect(root.openings).toBeUndefined();
      expect(root.removedTriangles).toBe(left.triangles.length);
      expect(current.removals.some((q) => q.location === L.RIGHT_LEG)).toBe(
        false,
      );
      expect(
        current.warnings.some(
          (w) => w.startsWith('source-') && w.includes('Right Leg'),
        ),
      ).toBe(true);
      expect(current.stockPieces).toHaveLength(1);
      const piece = current.stockPieces![0];
      expect(piece).toMatchObject({
        closedPod: true,
        openings: 0,
        hardpointId: seat.id,
        section: S.LEFT_SHIN,
        level,
        surfaceHash: surfaceDigest(edit.removed(original)),
      });
      expect(piece.mouths).toBeUndefined();
      expect(seat.section).toBe(S.LEFT_SHIN);
      expect(seat.group).toBe(G.Lower);
      expect(seat.anchor.rest.forward[0]).toBeCloseTo(0.19, 2);
      expect(seat.anchor.rest.forward[1]).toBeCloseTo(0.788, 2);
      expect(seat.anchor.rest.forward[2]).toBeCloseTo(-0.586, 2);
      expect(seatContact(seat)[2]).toBeCloseTo(root.center[2], 4);
      const pose = record.alignment.find(
        (q) => q.level === level && q.seat === seat.id,
      );
      expect(pose?.source).toBe('Measured pod');
      expect(pose?.width).toBeCloseTo(2.1, 0);
      expect(pose?.pitch).toBeCloseTo(-35.85, 0);
      expect(pose?.yaw).toBeCloseTo(13.53, 0);
      const { rest } = seat.anchor;
      const rolled = {
        ...seat,
        anchor: {
          ...seat.anchor,
          rest: {
            ...rest,
            up: [-rest.up[0], -rest.up[1], -rest.up[2]] as const,
          },
        },
      };
      expect(recoverShinDisc(root, seat, mesh, original)?.closedPod).toBe(true);
      expect(!!recoverShinDisc(root, rolled, mesh, original)).toBe(false);
      expect(
        !!recoverShinDisc({ ...root, rear: true }, seat, mesh, original),
      ).toBe(false);
      expect(
        !!recoverShinDisc(
          { ...root, width: root.width * 2 },
          seat,
          mesh,
          original,
        ),
      ).toBe(false);
    }
    verifyGalleryResult(job, result, false);
  },
  120000,
);
