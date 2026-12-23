/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { fitBarrels } from '../gallery/barrels';
import { pairedChestPairs } from '../gallery/chestPairs';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { pairedRetainedRack } from '../gallery/retainedHeadRack';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { muzzleRays } from '../gallery/verifyClearance';
import { galleryPrintFixture } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 60;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'grigori-c-grg-o-invictus';
const fixture = galleryPrintFixture(id);
async function fit() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const result = await prepareBody(job, recipes, directory, false);
  verifyGalleryResult(job, result, false);
  return result.record;
}
let pending: ReturnType<typeof fit> | undefined;
const measured = () => (pending ??= fit());

itWithModels(
  'fits the six Grigori head launch cells in the retained helmet without claiming a sixth removal',
  async () => {
    const print = await fixture();
    const record = await measured();
    expect(record.stockId).toBe('grigori-c-grg-oa-dominus');
    expect(record.approved).toBe(false);
    expect(record.review).toContain('strip-paired:5/6');
    expect(record.checks).toMatchObject({
      paired: 5,
      requested: 6,
      geometry: false,
      removals: false,
      registration: true,
      custom: true,
      sections: true,
    });
    expect(
      record.variants.filter((v) => v.studio.length || v.board.length),
    ).toEqual([]);
    const { roster } = print.stock.find((r) => r.id === record.stockId)!;
    for (const level of LEVELS) {
      const { table, surfaceHash, stockPlacements, warnings } =
        record.levels[level];
      const { original, strip } = print[level];
      expect(warnings).toContain('strip-launcher:Head:front:0/1');
      expect(surfaceDigest(strip.surfaces)).toBe(surfaceHash);
      for (const paint of [M.Eye, M.Helmet]) {
        const after = strip.surfaces.filter((s) => s.material === paint);
        expect(after.length).toBeGreaterThan(0);
        expect(surfaceDigest(after)).toBe(
          surfaceDigest(original.filter((s) => s.material === paint)),
        );
      }
      const source = stripMesh(original, G.Upper);
      const seat = table.hardpoints.find((s) => s.id === 'hd-front')!;
      const face = seat.podFace;
      expect(face?.profile?.wells).toHaveLength(6);
      const cells = face!.profile!.wells!.map((w) =>
        applyFrame(seat.anchor.rest, [w.x, face!.front, w.z]),
      );
      // All six centerlines miss the helmet. Its brow crosses the upper
      // middle bore just inside the rim, even on the coarser board mesh.
      const brow = frontFace(source, undefined, 0, 48.35, 1);
      expect(brow.depth).toBeGreaterThan(0.58);
      const crest = source.shells[brow.shell!].hi[1];
      const placement = stockPlacements.find((p) => p.hardpointId === seat.id)!;
      const gun = seatHardware(seat, [placement.style], level, SIZING)
        .weapons[0];
      const launcher = stripMesh(gun, G.Upper);
      const wall = frontFace(launcher, undefined, 0, 48.35, 1);
      expect(wall.depth).toBeGreaterThan(crest);
      const web = frontFace(source, undefined, 0, 46.925, 1);
      expect(groupBounds(gun, G.Upper).lo[1]).toBeLessThan(web.depth);
      const positions = new Set<string>();
      for (const [x, y, z] of cells) {
        const col = Math.round(x / 1.733),
          row = z > 47 ? 1 : 0;
        expect(x).toBeCloseTo(col * 1.733, 2);
        expect(z).toBeCloseTo(row ? 47.792 : 46.059, 2);
        positions.add(col + '/' + row);
        const hit = frontFace(source, undefined, x, z, 1);
        expect(hit.depth).toBeLessThan(-0.4);
        expect(y).toBeGreaterThan(wall.depth);
        expect(y).toBeLessThan(crest + 0.25);
      }
      expect(positions.size).toBe(6);
      const sourceInput = {
        tonnage: TONNAGE,
        assetId: print.asset.id,
        table,
        level,
        bodySurfaces: strip.surfaces,
        loadout: roster.loadout,
      };
      expect(assembleCustomMount(sourceInput).placements).toEqual(
        stockPlacements,
      );
      expect(
        assembleCustomMount({ ...sourceInput, omittedSections: [S.HEAD] })
          .placements,
      ).toEqual(stockPlacements.filter((p) => p.section !== S.HEAD));
      expect(
        seatHardware(seat, [], level, SIZING).supports.length,
      ).toBeGreaterThan(0);
    }
  },
  120000,
);

itWithModels(
  'returns the two Grigori torso wedges to the armor and seats four lasers inside the twin sockets',
  async () => {
    const print = await fixture();
    const record = await measured();
    for (const level of LEVELS) {
      const { table, stockPlacements } = record.levels[level];
      const { original, strip, paired } = print[level];
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
        const side = location === L.LEFT_TORSO ? -1 : 1;
        const parts = before.shells.filter(
          (s) =>
            s.lo[0] * side > 0 &&
            s.lo[2] > 33 &&
            s.hi[2] < 36 &&
            s.hi[1] > 6 &&
            s.hi[1] < 9,
        );
        const wedge = parts.find((s) => Math.abs(s.lo[0]) > 12)!;
        const double = parts.find((s) => s.hi[0] - s.lo[0] > 3)!;
        expect(witnessedShell(after, shellWitness(wedge))).toBeDefined();
        expect(witnessedShell(after, shellWitness(double))).toBeUndefined();
        const roots = paired.filter((r) => r.location === location);
        expect(roots).toHaveLength(2);
        expect(roots.reduce((n, r) => n + r.removedTriangles, 0)).toBe(
          double.triangles.length,
        );
        const seats = table.hardpoints
          .filter((s) => s.location === location && s.id.includes('front'))
          .sort(
            (a, b) =>
              Math.abs(a.anchor.rest.origin[0]) -
              Math.abs(b.anchor.rest.origin[0]),
          );
        expect(seats).toHaveLength(2);
        for (const [i, seat] of seats.entries()) {
          const prior = record.levels.studio.table.hardpoints.find(
            (s) => s.id === seat.id,
          )!;
          expect(seat.anchor.rest.scale).toBe(prior.anchor.rest.scale);
          expect(seat.anchor.rest.scale).toBeCloseTo(0.37, 2);
          const limit = roots.find(
            (r) => r.axis?.frame.origin[0] === seat.anchor.rest.origin[0],
          )!;
          expect(limit.maxPlugScale).toBe(seat.anchor.rest.scale);
          for (const invalid of [0, -1, NaN, Infinity]) {
            const [rejected] = fitBarrels(
              [{ ...limit, maxPlugScale: invalid }],
              [seat],
            );
            expect(rejected).toBe(seat);
          }
          const placement = stockPlacements.find(
            (p) => p.hardpointId === seat.id,
          )!;
          const gun = seatHardware(seat, [placement.style], level, SIZING)
            .weapons[0];
          const [ray] = muzzleRays(gun, seat.anchor.rest);
          expect(ray.origin.x).toBeCloseTo(side * (i ? 8.45 : 6.717), 1);
          expect(ray.origin.z).toBeCloseTo(34.034, 1);
          expect(groupBounds(gun, G.Upper).hi[1]).toBeCloseTo(double.hi[1], 1);
          expect(ray.direction.y).toBeGreaterThan(0.999);
        }
      }
    }
  },
  120000,
);

itWithModels(
  'rejects a displaced Grigori helmet brow even with all six original wells intact',
  async () => {
    const print = await fixture();
    const { board } = print;
    let moved = 0;
    const surfaces = board.strip.surfaces.map((s) => {
      if (s.group !== G.Upper || s.material !== M.Helmet) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (
          Math.abs(positions[i + 1] - 0.609) < 0.001 &&
          positions[i + 2] > 48
        ) {
          positions[i + 1] += 0.12;
          moved++;
        }
      }
      return { ...s, positions };
    });
    expect(moved).toBeGreaterThan(0);
    expect(
      pairedRetainedRack({
        ...print,
        board: { ...board, strip: { ...board.strip, surfaces } },
      }),
    ).toBeUndefined();
  },
  120000,
);

itWithModels(
  'rejects a displaced Grigori helmet floor even with its rim, plate bounds and five other cells intact',
  async () => {
    const print = await fixture();
    expect(pairedRetainedRack(print)?.wells).toHaveLength(6);
    const { board } = print;
    let moved = 0;
    const surfaces = board.strip.surfaces.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (
          Math.abs(positions[i + 1] + 0.6574) < 0.001 &&
          Math.hypot(positions[i] - 1.7355, positions[i + 2] - 47.8515) < 0.36
        ) {
          positions[i + 1] -= 0.04;
          moved++;
        }
      }
      return { ...s, positions };
    });
    expect(moved).toBeGreaterThan(0);
    expect(
      pairedRetainedRack({
        ...print,
        board: { ...board, strip: { ...board.strip, surfaces } },
      }),
    ).toBeUndefined();
  },
  120000,
);

itWithModels(
  'retains the original strip if the board no longer corroborates a Grigori armor wedge',
  async () => {
    const print = await fixture();
    const { geometry, studio, board } = print;
    const { status, roster } = print.stock.find(
      (row) => row.id === print.stockId,
    )!;
    const high = stripGalleryWeapons(studio.original, geometry, roster.loadout);
    const pair = (mesh: typeof board.original) => {
      const low = stripGalleryWeapons(mesh, geometry, roster.loadout);
      return pairedChestPairs(
        studio.original,
        mesh,
        { high, low },
        geometry,
        status,
      );
    };
    expect(pair(board.original)).toBeDefined();
    let moved = 0;
    const altered = board.original.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (
          Math.abs(positions[i] + 13.1032) < 0.001 &&
          Math.abs(positions[i + 1] - 6.7782) < 0.001 &&
          positions[i + 2] > 35 &&
          positions[i + 2] < 36
        ) {
          positions[i + 1] -= 0.2;
          moved++;
        }
      }
      return { ...s, positions };
    });
    expect(moved).toBeGreaterThan(0);
    expect(pair(altered)).toBeUndefined();
  },
  120000,
);
