/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Box3, Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { seatContact } from '../gallery/seats';
import { stripMesh } from '../gallery/stripMesh';
import { witnessedShell } from '../gallery/stripShellGeometry';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'jupiter-2';
const reference = 'jupiter-unknown';
const print = galleryPrintFixture(reference, undefined, id);

/** Width and height of one artist shell along the seat's own axes. */
function artistBox(
  mesh: ReturnType<typeof stripMesh>,
  triangles: readonly number[],
  rest: IFrame,
): { width: number; height: number } {
  const inverse = invertFrame({ ...rest, scale: 1 });
  const box = new Box3();
  for (const t of triangles)
    for (let k = 0; k < 3; k++) {
      const p = mesh.indices[t * 3 + k] * 3;
      box.expandByPoint(
        new Vector3(
          ...applyFrame(inverse, [
            mesh.positions[p],
            mesh.positions[p + 1],
            mesh.positions[p + 2],
          ]),
        ),
      );
    }
  const size = box.getSize(new Vector3());
  return { width: size.x, height: size.z };
}

itWithModels(
  'uses the two recessed bores for roll and the surviving armor for depth on both Jupiter arms',
  async () => {
    const p = await print();
    for (const level of LEVELS) {
      const { original, strip, paired } = p[level];
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      for (const [location, sign] of [
        [L.LEFT_ARM, -1],
        [L.RIGHT_ARM, 1],
      ] as const) {
        const raw = strip.removals.find((r) => r.location === location)!;
        const fit = paired.find((r) => r.location === location)!;
        expect(fit.stockPiece?.style).toBe('autocannon.ultra.s2.r10');
        expect(raw.stockPiece).toEqual(fit.stockPiece);
        expect(fit.sleeveWells).toBe(2);
        expect(fit.axis).toBeDefined();
        const { frame, width, height, reach } = fit.axis!;
        expect(frame.up[0]).toBeCloseTo(-sign * 0.342, 3);
        expect(frame.forward[2]).toBeCloseTo(-0.00887, 4);
        expect(frame.origin[1]).toBeCloseTo(27.968, 2);
        expect(width).toBeCloseTo(2.58, 1);
        expect(height).toBeCloseTo(1.28, 1);
        expect(reach).toBeCloseTo(
          level === MountLevel.Studio ? 2.055 : 2.263,
          3,
        );
        expect(fit.center).toEqual(applyFrame(frame, [0, -reach, 0]));
        expect(raw.center).not.toEqual(fit.center);
        expect(raw.axis?.frame.up[0] ?? 0).toBeCloseTo(0, 2);
        const piece = raw.stockPiece!;
        if (!('shells' in piece)) throw Error('missing original sleeve');
        expect(piece.shells).toHaveLength(1);
        const [witness] = piece.shells;
        expect(witnessedShell(before, witness)?.triangles).toHaveLength(
          raw.removedTriangles,
        );
        expect(witnessedShell(after, witness)).toBeUndefined();
      }
    }
  },
  90000,
);

itWithModels(
  'replays the four original Jupiter openings at each level and rejects incomplete or forged piece evidence',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(reference, id);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record.checks).toMatchObject({
      removals: true,
      sections: true,
      custom: true,
      registration: true,
      paired: 6,
      requested: 6,
    });
    expect(record.review).toEqual([]);
    await expectListedGaps(record);
    expect(record.variants).toHaveLength(4);
    expect(result.row.clear).toBe(4 - listedVariants(record).length);
    const p = await print();
    verifyGalleryResult(job, result, false);
    for (const level of LEVELS) {
      const data = record.levels[level];
      const pieces = data.stockPieces ?? [];
      expect(pieces).toHaveLength(2);
      for (const piece of pieces) {
        expect(piece.mouths).toHaveLength(2);
        const seat = customMountSeats(data.table).find(
          (s) => s.id === piece.hardpointId,
        )!;
        expect(seat.barrelFit?.estimated).toBeUndefined();
        // The artist's two bores stand 1.294 apart with radius 0.468.
        // The sleeve is scaled to the table box, and its mouths with it.
        const { original, strip } = p[level];
        const source = stripMesh(original, G.Upper);
        const stock = strip.removals.find(
          (r) => r.location === seat.location,
        )!.stockPiece!;
        if (!('shells' in stock)) throw Error('missing original sleeve');
        const shell = witnessedShell(source, stock.shells[0])!;
        const raw = artistBox(source, shell.triangles, seat.anchor.rest);
        const table = gunExtents(piece.style, level, {
          tonnage: job.body.tonnage,
          chassisId: data.table.chassisId,
        });
        const across = Math.sqrt(
          (table.width / raw.width) * (table.height / raw.height),
        );
        const [a, b] = piece.mouths!.map((m) => new Vector3(...m.origin));
        expect(a.distanceTo(b)).toBeCloseTo(1.294 * across, 2);
        const mid = a.clone().lerp(b, 0.5);
        expect(mid.distanceTo(new Vector3(...seatContact(seat)))).toBeCloseTo(
          level === MountLevel.Studio ? 2.055 : 2.263,
          3,
        );
        for (const mouth of piece.mouths!) {
          expect(mouth.radius).toBeCloseTo(0.468 * across, 2);
          for (const [i, v] of seat.anchor.rest.forward.entries())
            expect(mouth.direction[i]).toBeCloseTo(v, 10);
        }
      }
      const corrupt = (stockPieces: typeof pieces) => () =>
        verifyGalleryResult(
          job,
          {
            ...result,
            record: {
              ...record,
              levels: { ...record.levels, [level]: { ...data, stockPieces } },
            },
          },
          false,
        );
      expect(corrupt(pieces.slice(1))).toThrow(/Wrong gallery piece/);
      const [a, b] = pieces;
      expect(corrupt([{ ...a, mouths: b.mouths }, b])).toThrow(
        /Wrong gallery piece/,
      );
    }
  },
  150000,
);
