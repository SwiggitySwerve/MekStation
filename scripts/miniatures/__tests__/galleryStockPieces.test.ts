/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  sculpt,
  surfaces,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { sculptModule } from '@/components/gameplay/miniatureAssets/weapons';
import { launcherOpenings } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { sectionSubtree } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { firstHit, type Face } from '../gallery/barrelAxis';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { recoverStockPieces } from '../gallery/stockPieces';
import { stripMesh } from '../gallery/stripMesh';
import { tableSized } from '../gallery/tableSized';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

/** Every artist piece that was scaled to the table, in its printed size. */
const mockPrinted: Parameters<typeof tableSized>[] = [];
jest.mock('../gallery/tableSized', () => {
  const real = jest.requireActual('../gallery/tableSized');
  return {
    tableSized: (...args: Parameters<typeof tableSized>) => {
      mockPrinted.push(args);
      return real.tableSized(...args);
    },
  };
});

const id = 'antlion-lk-3d';
const style = 'artillery.mortar.s2.r4';

async function loadAntlion() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const prepared = await prepareBody(job, recipes, directory, false);
  const { record } = prepared;
  const roster = await readGalleryRoster(id, record.configuration);
  const choice = selectGalleryPrint(
    job,
    recipes,
    new Map([[id, roster]]),
    directory,
  );
  return { job, prepared, choice, roster, record };
}
let cached: ReturnType<typeof loadAntlion> | undefined;
const antlion = () => (cached ??= loadAntlion());

/** The artist's stock pieces of one detail level. */
function artist(
  { job, choice, record }: Awaited<ReturnType<typeof loadAntlion>>,
  level: (typeof LEVELS)[number],
) {
  const { paired, original, strip } = choice[level];
  const { table, stockPlacements: placements } = record.levels[level];
  const input = {
    tonnage: job.body.tonnage,
    table,
    original,
    paired,
    level,
    stockId: id,
    asset: choice.asset,
    body: strip.surfaces,
    placements,
  };
  return { input, stock: recoverStockPieces(input)! };
}

/** Where a point of the printed piece stands at table size: its length
 * becomes the table's about the seat, and one factor across the bore, about
 * its middle, gives it the table's width times height. */
function atTable(
  seat: ISeatHardpoint,
  level: (typeof LEVELS)[number],
  tonnage: number,
) {
  const [{ surfaces: print }] = mockPrinted.find(
    (call) => call[1] === seat && call[3] === level,
  )!;
  const frame = { ...seat.anchor.rest, scale: 1 };
  const inverse = invertFrame(frame);
  const { lo, hi } = groupBounds(transformByFrame(print, inverse), G.Upper);
  const table = gunExtents(style, level, { tonnage });
  const across = Math.sqrt(
    (table.width / (hi[0] - lo[0])) * (table.height / (hi[2] - lo[2])),
  );
  // The estimated barrel sets where the muzzle ends.
  const muzzle = seat.barrelFit!.front * seat.anchor.rest.scale;
  const factors = [across, muzzle / hi[1], across];
  const size = factors.map((factor, i) => (hi[i] - lo[i]) * factor);
  const middle = [(lo[0] + hi[0]) / 2, 0, (lo[2] + hi[2]) / 2];
  const map = (p: FrameVec3): FrameVec3 =>
    applyFrame(
      frame,
      applyFrame(inverse, p).map(
        (v, i) => middle[i] + (v - middle[i]) * factors[i],
      ) as unknown as FrameVec3,
    );
  return { map, factors, size, table };
}

itWithModels(
  'retains both twin mortar faces on the stock print without relabelling the rating or embedding raw geometry',
  async () => {
    const loaded = await antlion();
    const { record, job } = loaded;
    expect(record.approved).toBe(false);
    expect(record.checks.geometry).toBe(true);
    expect(launcherOpenings(style)).toBe(4);
    for (const level of LEVELS) {
      const evidence = record.levels[level];
      const stock = evidence.stockPlacements.filter((p) => p.style === style);
      expect(stock).toHaveLength(2);
      expect(evidence.stockPieces).toHaveLength(2);
      const { stock: recovered } = artist(loaded, level);
      for (const p of stock) {
        const piece = evidence.stockPieces!.find(
          (row) => row.instanceId === p.instanceId,
        )!;
        expect(piece).toMatchObject({
          assetId: id,
          level,
          sha256: job.asset[level].sha256,
          hardpointId: p.hardpointId,
          style,
          openings: 2,
          section: p.section,
        });
        expect(piece.surfaceHash).toMatch(/^[a-f0-9]{64}$/);
        const alignment = record.alignment.find(
          (row) => row.level === level && row.seat === p.hardpointId,
        )!;
        expect(alignment.pitch).toBeCloseTo(40, 2);
        expect(alignment.issue).toContain('2 artist tubes for mortar rating 4');
        expect(alignment.issue).not.toContain('4 replacement openings');
        // Both levels use the independently corroborated studio contact.
        const seat = evidence.table.hardpoints.find(
          (s) => s.id === p.hardpointId,
        )!;
        const mortar = record.levels.studio.removals.find(
          (r) => r.twin && r.location === seat.location,
        )!.twin!;
        const sizing = { tonnage: job.body.tonnage };
        const fitted = recovered.pieces.find(
          (row) => row.instanceId === p.instanceId,
        )!;
        const { lo, hi } = groupBounds(
          transformByFrame(
            recovered.hardware(seat, [style], level, sizing).weapons[0],
            invertFrame({ ...seat.anchor.rest, scale: 1 }),
          ),
          G.Upper,
        );
        expect(fitted.surfaceHash).toBe(piece.surfaceHash);
        const { factors, size, table } = atTable(seat, level, job.body.tonnage);
        expect(hi[0] - lo[0]).toBeCloseTo(size[0], 4);
        expect(hi[1] - lo[1]).toBeCloseTo(size[1], 4);
        expect(hi[2] - lo[2]).toBeCloseTo(size[2], 4);
        expect((hi[0] - lo[0]) * (hi[2] - lo[2])).toBeCloseTo(
          table.width * table.height,
          3,
        );
        // The printed mouth keeps its place in proportion to the piece.
        const contact = HEEL_INSET * seat.anchor.rest.scale;
        expect(alignment.depth).toBeCloseTo(
          (mortar.reach + contact) * factors[1] - contact,
          4,
        );
      }
      expect(JSON.stringify(evidence)).not.toMatch(
        /"(indices|positions|normals)":/,
      );
    }
  },
  60000,
);

function faces(surfaces: readonly IMiniatureSurface[]): Face[] {
  const mesh = stripMesh(surfaces, G.Upper);
  const vertex = (i: number) =>
    new Vector3().fromArray(mesh.positions, mesh.indices[i] * 3);
  const result: Face[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3)
    result.push([vertex(i), vertex(i + 1), vertex(i + 2)]);
  return result;
}

itWithModels(
  'replays each actual tube, cap and bore through MKPL and drops the complete piece with its own side',
  async () => {
    const loaded = await antlion();
    const { choice, record, roster, job } = loaded;
    const { tonnage } = job.body;
    const sizing = { tonnage };
    for (const level of LEVELS) {
      const { paired, original } = choice[level];
      const {
        table,
        stockPlacements: placements,
        surfaceHash,
        customLoadout,
      } = record.levels[level];
      const { input, stock } = artist(loaded, level);
      const body = input.body;
      const other = LEVELS.find((l) => l !== level)!;
      expect(recoverStockPieces({ ...input, level: other })).toBeUndefined();
      expect(
        recoverStockPieces({ ...input, stockId: 'another-variant' }),
      ).toBeUndefined();
      expect(
        recoverStockPieces({
          ...input,
          table: { ...table, chassisId: 'another-print' },
        }),
      ).toBeUndefined();
      expect(
        recoverStockPieces({
          ...input,
          paired: paired.map((r) => ({ ...r, envelope: undefined })),
        }),
      ).toBeUndefined();
      expect(
        recoverStockPieces({
          ...input,
          paired: paired.map((r) => ({ ...r, rear: !r.rear })),
        }),
      ).toBeUndefined();
      expect(
        recoverStockPieces({
          ...input,
          placements: [...placements, ...placements],
        }),
      ).toBeUndefined();
      expect(
        recoverStockPieces({
          ...input,
          placements: placements.map((p) => ({
            ...p,
            style: 'laser.s2' as const,
          })),
        }),
      ).toBeUndefined();
      const request = {
        tonnage,
        assetId: id,
        table,
        level,
        bodySurfaces: body,
        loadout: roster.loadout,
      };
      const stockFit = assembleCustomMount(request, stock.hardware);
      expect(stockFit.placements).toEqual(placements);
      expect(surfaceDigest(stockFit.surfaces)).not.toBe(
        surfaceDigest(assembleCustomMount(request).surfaces),
      );
      expect(
        surfaceDigest(
          assembleCustomMount({ ...request, loadout: [] }, stock.hardware)
            .surfaces,
        ),
      ).toBe(surfaceHash);
      const replacement = { ...request, loadout: customLoadout };
      expect(
        surfaceDigest(
          assembleCustomMount(replacement, stock.hardware).surfaces,
        ),
      ).toBe(surfaceDigest(assembleCustomMount(replacement).surfaces));
      const prior = faces(original);
      const after = faces(stockFit.surfaces);
      const bare = faces(body);
      expect(stock.pieces).toHaveLength(2);
      for (const piece of stock.pieces) {
        const seat = table.hardpoints.find((s) => s.id === piece.hardpointId)!;
        const r = paired.find((p) => p.twin && p.location === seat.location)!;
        const axis = new Vector3(...r.twin!.frame.forward);
        const tubes = stock.hardware(seat, [style], level, sizing).weapons[0];
        expect(surfaceDigest(tubes)).toBe(piece.surfaceHash);
        expect(stripMesh(tubes, G.Upper).shells).toHaveLength(2);
        expect(
          surfaceDigest(
            stock.hardware(seat, [style], other, sizing).weapons[0],
          ),
        ).toBe(
          surfaceDigest(seatHardware(seat, [style], other, sizing).weapons[0]),
        );
        expect(
          surfaceDigest(
            stock.hardware({ ...seat }, [style], level, sizing).weapons[0],
          ),
        ).not.toBe(piece.surfaceHash);
        const omittedSections = sectionSubtree(
          piece.section,
          record.configuration,
        );
        const loss = assembleCustomMount(
          { ...request, omittedSections },
          stock.hardware,
        );
        expect(
          loss.placements
            .filter((p) => p.style === style)
            .map((p) => p.instanceId),
        ).toEqual(
          stock.pieces.filter((p) => p !== piece).map((p) => p.instanceId),
        );
        const absent = faces(loss.surfaces);
        const split = faces(tubes);
        const { map, factors } = atTable(seat, level, tonnage);
        for (const mouth of r.twin!.mouths) {
          const cast = (p: readonly [number, number, number], dir: Vector3) =>
            new Ray(
              new Vector3(...p).addScaledVector(dir, 0.1),
              dir.clone().negate(),
            );
          const depth = firstHit(cast(mouth.tip, axis), prior);
          expect(depth).toBeLessThan(0.3);
          // The ray starts 0.1 ahead of the tip; the recess is to scale.
          const sized = 0.1 + (depth - 0.1) * factors[1];
          const ray = cast(map(mouth.tip), axis);
          expect(firstHit(ray, split)).toBeCloseTo(sized, 5);
          expect(firstHit(ray, after)).toBeCloseTo(firstHit(ray, split), 6);
          expect(firstHit(ray, absent)).toBeGreaterThan(1);
          expect(firstHit(ray, bare)).toBeGreaterThan(1);
          expect(firstHit(cast(mouth.root, axis), bare)).toBeCloseTo(0.1, 5);
          const root = map(mouth.root);
          // The capped root may sink into the body, never leave it.
          expect(
            new Vector3(...root).sub(new Vector3(...mouth.root)).dot(axis),
          ).toBeLessThanOrEqual(1e-6);
          expect(
            firstHit(cast(root, axis.clone().negate()), split),
          ).toBeCloseTo(0.1, 5);
        }
      }
      expect(surfaceDigest(body)).toBe(surfaceHash);
    }
  },
  90000,
);

itWithModels(
  'rejects an artist piece attributed to the wrong GLB, seat or style at the worker boundary',
  async () => {
    const { job, prepared, record } = await antlion();
    verifyGalleryResult(job, prepared, false);
    const { board } = record.levels;
    const [a, b] = board.stockPieces!;
    for (const bad of [
      { ...a, sha256: record.levels.studio.input.sha256 },
      { ...a, hardpointId: b.hardpointId },
      { ...a, style: 'laser.s2' as const },
      b,
    ]) {
      const edited = {
        ...record,
        levels: {
          ...record.levels,
          board: { ...board, stockPieces: [bad, b] },
        },
      };
      expect(() =>
        verifyGalleryResult(job, { ...prepared, record: edited }, false),
      ).toThrow('Wrong gallery piece');
    }
  },
  60000,
);

for (const ref of [
  'thunder-thr-1l',
  'thunderbolt-tdr-5s',
  'thunderbolt-iic-unknown',
]) {
  itWithModels(
    'keeps a single Flamer nozzle open and proportionate on the actual arm of ' +
      ref,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const result = await prepareBody(job, recipes, directory, false);
      verifyGalleryResult(job, result, false);
      for (const level of LEVELS) {
        const { table, customLoadout, customIssues, probeIssues, stockPieces } =
          result.record.levels[level];
        const sizing = { tonnage: job.body.tonnage };
        const seat = table.hardpoints.find((s) => s.id === 'ra-front')!;
        expect(customLoadout).toContainEqual(
          expect.objectContaining({ location: seat.location, name: 'Flamer' }),
        );
        expect(customIssues).toEqual([]);
        expect(probeIssues).toEqual([]);
        const local = (style: 'flamer.s1' | 'laser.s2') =>
          transformByFrame(
            seatHardware(seat, [style], level, sizing).weapons[0],
            invertFrame(seat.anchor.rest),
          );
        const nozzle = local('flamer.s1');
        const { lo, hi } = groupBounds(nozzle, G.Upper);
        const native = groupBounds(
          surfaces(sculpt(level, (f) => sculptModule(f, 'flamer.s1'))),
          G.Upper,
        );
        // The frame of the seat divides its own scale out.
        const size = gunExtents('flamer.s1', level, sizing);
        const box = [size.width, size.length, size.height].map(
          (v) => v / seat.anchor.rest.scale,
        );
        const wide = box[0] / (native.hi[0] - native.lo[0]);
        const long = hi[1] / native.hi[1];
        const polygons = faces(nozzle);
        const depth = (x: number) =>
          firstHit(
            new Ray(new Vector3(x * wide, hi[1] + 1, 0), new Vector3(0, -1, 0)),
            polygons,
          );
        // The pilot nozzle extends beyond the main rim. Compare the actual
        // annulus and center along the firing axis, not the bounding box.
        for (const x of [-0.45, 0, 0.45]) {
          expect(depth(x)).toBeLessThan(hi[1] + 1);
          expect(depth(x) - depth(0.97)).toBeGreaterThan(0.45 * long);
        }
        for (const k of [0, 2] as const)
          expect(hi[k] - lo[k]).toBeCloseTo(box[k], 4);
        if (ref === 'thunder-thr-1l') {
          expect(stockPieces).toContainEqual(
            expect.objectContaining({ openings: 5, hardpointId: seat.id }),
          );
          // A face of ports gives no length.
          expect(hi[1] - lo[1]).toBeCloseTo(box[1], 4);
          const laser = groupBounds(local('laser.s2'), G.Upper);
          expect(laser.hi[1]).toBeGreaterThan(laser.hi[0] - laser.lo[0]);
          expect(seat.anchor.rest.forward[2]).toBeCloseTo(0.28789, 4);
        } else expect(hi[1]).toBeCloseTo(seat.barrelFit!.front, 4);
      }
    },
    90000,
  );
}

for (const [ref, styleId, n, openings] of [
  ['thunder-thr-1l', 'artillery.arrow-iv.s3', 1, 5],
  ['jaguar-unknown', 'machine-gun.s1', 6, 4],
] as const) {
  itWithModels(
    'preserves the original multi-port sleeves in stock on ' + ref,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const result = await prepareBody(job, recipes, directory, false);
      verifyGalleryResult(job, result, false);
      const { record } = result;
      expect(record.approved).toBe(false);
      expect(record.checks.removals).toBe(false);
      await expectListedGaps(record);
      for (const level of LEVELS) {
        const evidence = record.levels[level];
        expect(evidence.stockPieces).toHaveLength(n);
        if (ref === 'jaguar-unknown') {
          expect(
            evidence.stockPieces!.map((p) => p.casingCuts?.length).sort(),
          ).toEqual([1, 1, 1, 1, 2, 2]);
        }
        for (const p of evidence.stockPieces!) {
          expect(p.style).toBe(styleId);
          expect(p.openings).toBe(openings);
          const row = record.alignment.find(
            (r) => r.instanceId === p.instanceId && r.level === level,
          )!;
          expect(row.issue).toContain(
            'Preserved ' + openings + ' artist openings',
          );
          if (ref === 'jaguar-unknown')
            expect(row.issue).toContain('Trimmed overlapping casing');
          else expect(p.casingCuts).toBeUndefined();
          expect(row.issue).not.toContain('Check replacement');
        }
      }
    },
    90000,
  );
}
