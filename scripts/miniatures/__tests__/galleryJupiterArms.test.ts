/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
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

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'jupiter-2';
const reference = 'jupiter-unknown';
const print = galleryPrintFixture(reference, undefined, id);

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
      geometry: true,
      paired: 6,
      requested: 6,
    });
    expect(result.row.clear).toBe(4);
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
        const [a, b] = piece.mouths!.map((m) => new Vector3(...m.origin));
        expect(a.distanceTo(b)).toBeCloseTo(1.294, 2);
        const mid = a.clone().lerp(b, 0.5);
        expect(mid.distanceTo(new Vector3(...seatContact(seat)))).toBeCloseTo(
          level === MountLevel.Studio ? 2.055 : 2.263,
          3,
        );
        for (const mouth of piece.mouths!) {
          expect(mouth.radius).toBeCloseTo(0.468, 2);
          expect(mouth.direction).toEqual(seat.anchor.rest.forward);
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
