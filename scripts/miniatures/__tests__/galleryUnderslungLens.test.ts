/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedArmClusters } from '../gallery/armClusters';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { pairedUnderslungLens } from '../gallery/underslungLens';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'sunder-sd1-o';
const fixture = galleryPrintFixture(ref);
itWithModels(
  'seats the Sunder laser below its LB-X at the measured lens depth on both meshes',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([ref]);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('sunder-sd1-og');
    expect(record.checks).toMatchObject({
      paired: 4,
      requested: 4,
      removals: true,
      registration: true,
      geometry: listedVariants(record).length === 0,
      sections: true,
      custom: true,
    });
    expect(record.approved).toBe(false);
    expect(record.variants).toHaveLength(11);
    await expectListedGaps(record);
    expect(record.review).toEqual([]);
    for (const level of ['studio', 'board'] as const) {
      const { table, stockPlacements, warnings } = record.levels[level];
      expect(warnings).toEqual([]);
      expect(
        stockPlacements.filter((w) => w.hardpointId.startsWith('la-')),
      ).toMatchObject([
        { hardpointId: 'la-front', style: 'autocannon.lb-x.s3.r20' },
        { hardpointId: 'la-front-2', style: 'laser.er.s2' },
      ]);
      const seat = table.hardpoints.find((s) => s.id === 'la-front-2')!;
      const [x, y, z] = seatContact(seat);
      expect(x).toBeCloseTo(-20.6696, 3);
      expect(y).toBeCloseTo(11.6336, 3);
      expect(z).toBeCloseTo(32.8685, 3);
      const { rest } = seat.anchor;
      expect(rest.forward).toEqual([0, 1, 0]);
      expect(rest.up).toEqual([0, 0, 1]);
      expect(rest.scale * seat.barrelFit!.width).toBeCloseTo(1.6015, 3);
      expect(applyFrame(rest, [0, seat.barrelFit!.front, 0])[1]).toBeCloseTo(
        12.0354,
        3,
      );
      expect(
        record.alignment.find((a) => a.level === level && a.seat === seat.id)
          ?.source,
      ).toBe('Measured barrel');
    }
  },
  90000,
);

itWithModels(
  'retains the Sunder bracket and rejects a flattened board lens or reversed loadout',
  async () => {
    const print = await fixture();
    const { geometry, stock, stockId } = print;
    const { roster, status } = stock.find((s) => s.id === stockId)!;
    const studio = print.studio.original,
      board = print.board.original;
    const strip = (mesh: typeof studio) =>
      stripGalleryWeapons(mesh, geometry, roster.loadout);
    const high = strip(studio),
      low = strip(board);
    const right = (s: typeof high) =>
      s.removals.filter((r) => r.location === L.RIGHT_ARM);
    const prior = [right(high), right(low)].map((rows) =>
      rows.map((r) => ({ ...r })),
    );
    const before = [surfaceDigest(high.surfaces), surfaceDigest(low.surfaces)];
    const measure = (body = board, requirements = status) =>
      pairedArmClusters(
        { high, low: body === board ? low : strip(body) },
        {
          studio,
          board: body,
          roster,
          status: requirements,
          geometry,
          identified: true,
        },
      );
    const lens = pairedUnderslungLens({ high, low }, board, geometry, status)!;
    expect([right(lens.high), right(lens.low)]).toEqual(prior);
    const fit = measure();
    expect(!!fit).toBe(true);
    expect(fit!.boardAxes?.size).toBe(2);
    for (const [source, lensOnly, clean, untouched] of [
      [studio, lens.high, fit!.high, prior[0]],
      [board, lens.low, fit!.low, prior[1]],
    ] as const) {
      const original = stripMesh(source, G.Upper),
        bare = stripMesh(clean.surfaces, G.Upper);
      const brace = original.shells.find(
        (s) =>
          Math.abs(s.hi[1] - 11.735) < 0.005 &&
          Math.abs(s.lo[2] - 32.92) < 0.01 &&
          s.hi[0] < -19,
      )!;
      expect(!!witnessedShell(bare, shellWitness(brace))).toBe(true);
      const laser = clean.removals.find(
        (r) => r.location === L.LEFT_ARM && r.kind === 'trim',
      )!;
      const [x, y, z] = laser.center;
      expect(laser.capTriangles).toBeGreaterThan(0);
      expect(frontFace(original, undefined, x, z, 1).depth).toBeGreaterThan(
        11.95,
      );
      expect(frontFace(bare, undefined, x, z, 1).depth).toBeCloseTo(y, 4);
      // The diagonal cap adds only the lower studio axis. Both board
      // measurements live in a separate map keyed by unchanged removals.
      expect(surfaceDigest(clean.surfaces)).toBe(
        surfaceDigest(lensOnly.surfaces),
      );
      const [lower, upper] = untouched;
      expect(untouched).toHaveLength(2);
      expect(lower.center[2]).toBeLessThan(upper.center[2]);
      expect(lower.axis).toBeUndefined();
      expect(upper.axis).toBeDefined();
      expect(right(clean)).toEqual(
        source === studio
          ? [{ ...lower, axis: expect.any(Object) }, upper]
          : untouched,
      );
      for (const root of right(clean)) {
        const axis = (
          source === studio ? root.axis : fit!.boardAxes!.get(root)
        )!;
        const [tx, ty, tz] = axis.frame.origin;
        const mouth = frontFace(original, undefined, tx, tz, 1);
        const shell = original.shells[mouth.shell!];
        expect(shell.triangles).toHaveLength(root.removedTriangles);
        expect(shell.hi[1]).toBeCloseTo(ty, 3);
        const [hx, hy, hz] = applyFrame(axis.frame, [0, -axis.reach, 0]);
        expect(frontFace(bare, undefined, hx, hz, 1).depth).toBeCloseTo(hy, 4);
      }
    }
    let moved = 0;
    const flat = board.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (
          Math.hypot(positions[i] + 20.674, positions[i + 2] - 32.875) < 0.57 &&
          positions[i + 1] > 11.78
        ) {
          positions[i + 1] = 12.0362;
          moved++;
        }
      }
      return { ...s, positions };
    });
    expect(moved).toBeGreaterThan(0);
    expect(measure(flat) === undefined).toBe(true);
    expect(
      measure(board, {
        ...status,
        weapons: status.weapons.map((w) =>
          w.location === L.LEFT_ARM ? { ...w, isRearMounted: true } : w,
        ),
      }) === undefined,
    ).toBe(true);
    expect([surfaceDigest(high.surfaces), surfaceDigest(low.surfaces)]).toEqual(
      before,
    );
  },
  90000,
);
