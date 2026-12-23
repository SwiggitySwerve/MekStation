/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { pairPrint } from '../gallery/pairedPrint';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { muzzleRays } from '../gallery/verifyClearance';
import { galleryPrintFixture } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'harpagos-unknown';
const fixture = galleryPrintFixture(id, C.QUADVEE);

itWithModels(
  'seats both Harpagos Gauss muzzles at the artist tips without claiming a labeled appearance',
  async () => {
    const print = await fixture();
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const result = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, result, false);
    const { record } = result;
    expect(record.approved).toBe(false);
    expect(record.selection.identified).toBe(false);
    expect(record.review).toContain('strip-unlabeled:' + print.asset.id);
    expect(record.checks).toMatchObject({
      paired: 2,
      requested: 2,
      removals: false,
      geometry: false,
      registration: true,
      sections: true,
      custom: true,
    });
    expect(record.variants[0].clear).toBe(true);
    for (const level of LEVELS) {
      const { table, stockPlacements, stockPieces, surfaceHash } =
        record.levels[level];
      expect(stockPieces).toBeUndefined();
      const { original, strip } = print[level];
      const source = stripMesh(original, G.Upper);
      const body = stripMesh(strip.surfaces, G.Upper);
      const input = {
        tonnage: TONNAGE,
        assetId: print.asset.id,
        bodySurfaces: strip.surfaces,
        table,
        level,
        loadout: print.stock[0].roster.loadout,
      };
      expect(assembleCustomMount(input).placements).toEqual(stockPlacements);
      expect(
        surfaceDigest(assembleCustomMount({ ...input, loadout: [] }).surfaces),
      ).toBe(surfaceHash);
      expect(stockPlacements).toHaveLength(2);
      for (const placement of stockPlacements) {
        const seat = table.hardpoints.find(
          (s) => s.id === placement.hardpointId,
        )!;
        const side = seat.id === 'lt-front' ? -1 : 1;
        // Read the tip from each long liner, independently of the fitted table.
        const inserts = source.shells.filter(
          (s) => s.lo[2] > 37 && s.hi[1] > 21.6 && s.lo[0] * side > 0,
        );
        expect(inserts).toHaveLength(1);
        const tip = inserts[0].hi[1];
        const gun = seatHardware(seat, [placement.style], level, SIZING)
          .weapons[0];
        expect(groupBounds(gun, G.Upper).hi[1]).toBeCloseTo(tip, 4);
        const [ray] = muzzleRays(gun, seat.anchor.rest);
        expect(ray.origin.x).toBeCloseTo(side * 7.614, 1);
        expect(ray.origin.z).toBeCloseTo(38.464, 1);
        expect(ray.direction.toArray()).toEqual([0, 1, 0]);
        const jacket = frontFace(
          body,
          undefined,
          ray.origin.x,
          ray.origin.z,
          1,
        );
        expect(tip - jacket.depth).toBeCloseTo(
          level === 'studio' ? 0.618 : 0.29,
          2,
        );
        expect(
          assembleCustomMount({ ...input, omittedSections: [seat.section] })
            .placements,
        ).toEqual(stockPlacements.filter((p) => p !== placement));
      }
    }
  },
  90000,
);

itWithModels(
  'rejects both Harpagos axes if one reduced bore floor no longer matches the print',
  async () => {
    const print = await fixture();
    const { roster, status } = print.stock[0];
    const measure = (board: typeof print.board.original) =>
      pairPrint({
        studio: print.studio.original,
        board,
        geometry: print.geometry,
        identified: false,
        roster,
        status,
        variants: [status.weapons],
      });
    const board = print.board.original.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      // Move the two surviving floor vertices while leaving sleeve, tip,
      // bounds and triangle count intact.
      for (let i = 0; i < positions.length; i += 3)
        if (
          positions[i] > 0 &&
          Math.abs(positions[i + 1] - 21.3) < 0.0001 &&
          positions[i + 2] > 38
        )
          positions[i] += 0.15;
      return { ...s, positions };
    });
    const altered = measure(board);
    for (const level of LEVELS) {
      expect(print[level].paired.map((r) => !!r.axis)).toEqual([true, true]);
      expect(altered[level].strip.removals).toEqual(
        print[level].strip.removals,
      );
      expect(altered[level].paired.map((r) => !!r.axis)).toEqual([
        false,
        false,
      ]);
    }
  },
  90000,
);
