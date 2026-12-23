/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { galleryPrints } from '../gallery/selection';
import { recoverStockPieces } from '../gallery/stockPieces';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { tableSized } from '../gallery/tableSized';
import { createClearanceCheck } from '../gallery/verifyClearance';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'blitzkrieg-btz-3f';
const style = 'autocannon.ultra.s3.r20';

itWithModels(
  'recovers both roof mouths and their internal details only on the matching Blitzkrieg stock seat',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const rosters = new Map<string, IGalleryRoster>();
    for (const variant of job.body.variantIds)
      rosters.set(variant, await readGalleryRoster(variant, C.BIPED));
    const prints = [...galleryPrints(job, recipes, rosters, directory)];
    const choice = prints.find((p) => p.stockId === id)!;
    const other = prints.find((p) => p.stockId === 'blitzkrieg-btz-4f')!;
    const prepared = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, prepared, false);
    const { record } = prepared;
    expect(record.approved).toBe(false);
    await expectListedGaps(record);
    const sizing = { tonnage: job.body.tonnage };
    for (const level of LEVELS) {
      expect(other[level].paired[0].sleeveWells).toBeUndefined();
      const { original, strip, paired } = choice[level];
      const [root] = paired;
      expect(root).toMatchObject({ sleeveWells: 2, stockPiece: { style } });
      expect(
        record.alignment.find(
          (row) => row.level === level && row.seat === 'ct-front',
        ),
      ).toMatchObject({
        source: 'Measured barrel',
        issue: expect.stringContaining('Preserved 2 artist openings'),
      });
      const {
        table,
        stockPlacements: placements,
        stockPieces,
      } = record.levels[level];
      const seat = table.hardpoints.find((s) => s.id === 'ct-front')!;
      const body = strip.surfaces;
      const input = {
        tonnage: job.body.tonnage,
        asset: choice.asset,
        level,
        table,
        stockId: id,
        original,
        body,
        paired,
        placements,
      };
      const stock = recoverStockPieces(input)!;
      expect(stock.pieces).toEqual(stockPieces);
      expect(stock.pieces).toHaveLength(1);
      const [piece] = stock.pieces;
      expect(piece).toMatchObject({
        openings: 2,
        level,
        style,
        section: S.CENTER_TORSO,
        sha256: choice.asset[level].sha256,
      });
      // Select the source roof by height, independently of the recorded witnesses.
      const mesh = stripMesh(original, G.Upper);
      const roof = mesh.shells.filter((s) => s.lo[2] > 43 && s.hi[1] > 5);
      const edits = new StripEdits(mesh);
      expect(edits.remove(roof.flatMap((s) => s.triangles))).toBe(true);
      const printed = edits.removed(original);
      const sized = tableSized(
        { surfaces: printed },
        seat,
        style,
        level,
        sizing,
      );
      expect(surfaceDigest(sized.surfaces)).toBe(piece.surfaceHash);
      // One factor across the bore, giving the table's width times height.
      const inSeat = (surfaces: typeof printed) => {
        const { lo, hi } = groupBounds(
          transformByFrame(
            surfaces,
            invertFrame({ ...seat.anchor.rest, scale: 1 }),
          ),
          G.Upper,
        );
        return { width: hi[0] - lo[0], height: hi[2] - lo[2] };
      };
      const from = inSeat(printed),
        to = inSeat(sized.surfaces),
        box = gunExtents(style, level, sizing);
      const across = to.width / from.width;
      expect(to.height / from.height).toBeCloseTo(across, 4);
      expect(to.width * to.height).toBeCloseTo(box.width * box.height, 3);
      const hardware = stock.hardware(seat, [style], level, sizing);
      expect(surfaceDigest(hardware.weapons[0])).toBe(piece.surfaceHash);
      expect(hardware.mouths).toHaveLength(2);
      const local = invertFrame(root.axis!.frame);
      for (const [i, mouth] of hardware.mouths!.entries()) {
        const [x, y, z] = applyFrame(local, mouth.origin);
        expect(x).toBeCloseTo((i ? 1.02 : -1.02) * across, 1);
        expect(y).toBeCloseTo(0, 1);
        expect(z).toBeCloseTo(0, 1);
        expect(mouth.radius).toBeCloseTo(0.739 * across, 2);
        root.axis!.frame.forward.forEach((v, k) =>
          expect(mouth.direction[k]).toBeCloseTo(v, 10),
        );
      }
      const inspection = createClearanceCheck(
        body,
        level,
        sizing,
        stock.hardware,
      ).inspect({ seat, styles: [style] });
      expect(inspection.issues).toEqual([]);
      expect(inspection.parts[0].rays).toHaveLength(10);
      const source = {
        tonnage: job.body.tonnage,
        assetId: choice.asset.id,
        level,
        bodySurfaces: body,
        table,
        loadout: rosters.get(id)!.loadout,
      };
      expect(assembleCustomMount(source, stock.hardware).placements).toEqual(
        placements,
      );
      expect(
        surfaceDigest(
          assembleCustomMount({ ...source, loadout: [] }, stock.hardware)
            .surfaces,
        ),
      ).toBe(surfaceDigest(body));
      expect(
        assembleCustomMount(
          { ...source, omittedSections: [S.CENTER_TORSO] },
          stock.hardware,
        ).placements,
      ).toEqual([]);
      expect(stock.hardware(seat, ['laser.s2'], level, sizing)).toEqual(
        seatHardware(seat, ['laser.s2'], level, sizing),
      );
      expect(
        stock.hardware({ ...seat }, [style], level, sizing).mouths,
      ).toBeUndefined();
      expect(
        recoverStockPieces({ ...input, stockId: other.stockId }),
      ).toBeUndefined();

      // Flatten just the right-hand floor. Bounds, triangle count and envelope
      // still agree, so provenance alone cannot certify a second open muzzle.
      const altered = original.map((s) => {
        if (s.group !== G.Upper) return s;
        const positions = s.positions.slice();
        for (let i = 0; i < positions.length; i += 3) {
          const p = new Vector3().fromArray(positions, i);
          const [x, y, z] = applyFrame(local, p.toArray());
          if (x > 0 && x < 2 && Math.abs(z) < 1 && Math.abs(y + 0.35) < 0.02)
            p.addScaledVector(
              new Vector3(...root.axis!.frame.forward),
              -y - 0.04,
            ).toArray(positions, i);
        }
        return { ...s, positions };
      });
      expect(
        recoverStockPieces({ ...input, original: altered }),
      ).toBeUndefined();
    }
  },
  90000,
);
