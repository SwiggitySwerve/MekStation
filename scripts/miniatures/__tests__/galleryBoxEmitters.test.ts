/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedArmClusters } from '../gallery/armClusters';
import { readGalleryJobs } from '../gallery/inputs';
import { pairedInsetRacks } from '../gallery/insetRacks';
import { prepareBody } from '../gallery/prepare';
import { pairedHeadOptic } from '../gallery/retainedHeadOptic';
import { seatContact } from '../gallery/seats';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'gallant-glt-7-0';
const fixture = galleryPrintFixture(ref);

itWithModels(
  'seats the two Gallant lasers inside different armored boxes, preserving the shoulder and cockpit',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([ref]);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('gallant-glt-10-0');
    expect(record.checks).toMatchObject({
      paired: 3,
      requested: 4,
      sections: true,
      registration: true,
      custom: true,
    });
    expect(record.approved).toBe(false);
    expect(record.variants).toHaveLength(3);
    await expectListedGaps(record);
    for (const level of ['studio', 'board'] as const) {
      const { table, warnings, removals, stockPlacements } =
        record.levels[level];
      expect(warnings).toContain('strip-unresolved:Head:front:0/1');
      expect(removals.some((r) => r.location === L.HEAD)).toBe(false);
      const nozzle = table.hardpoints.find((s) => s.location === L.HEAD)!;
      const [cx, cy, cz] = seatContact(nozzle);
      expect(cx).toBeCloseTo(5.4464, 3);
      expect(cy).toBeCloseTo(6.8377, 3);
      expect(cz).toBeCloseTo(44.132, 3);
      expect(nozzle.barrelFit?.estimated).toBe(true);
      const flamer = record.alignment.find(
        (a) => a.level === level && a.seat === nozzle.id,
      )!;
      expect(flamer.issue).toBe('Original axis unmeasured');
      expect(flamer.depth).toBeCloseTo(0.441, 2);
      expect(warnings.some((w) => w.includes(L.RIGHT_ARM))).toBe(false);
      expect(removals.find((r) => r.location === L.LEFT_TORSO)?.openings).toBe(
        7,
      );
      const seats = table.hardpoints
        .filter((s) => s.location === L.RIGHT_ARM)
        .sort((a, b) => b.anchor.rest.origin[2] - a.anchor.rest.origin[2]);
      expect(seats).toHaveLength(2);
      for (const [i, seat] of seats.entries()) {
        const { rest } = seat.anchor;
        const [x, y, z] = applyFrame(rest, [0, HEEL_INSET, 0]);
        expect(x).toBeCloseTo(13.4719, 3);
        expect(y).toBeCloseTo(21.3731, 3);
        expect(z).toBeCloseTo(i === 0 ? 40.4744 : 36.4107, 3);
        expect(rest.forward).toEqual([0, 1, 0]);
        expect(rest.up).toEqual([0, 0, 1]);
        expect(seat.barrelFit?.estimated).toBeUndefined();
        expect(applyFrame(rest, [0, seat.barrelFit!.front, 0])[1]).toBeCloseTo(
          22.3547,
          3,
        );
        expect(seat.barrelFit!.width * rest.scale).toBeCloseTo(1.14, 2);
        expect(
          stockPlacements.filter((p) => p.hardpointId === seat.id),
        ).toHaveLength(1);
        const fit = record.alignment.find(
          (a) => a.level === level && a.seat === seat.id,
        )!;
        expect(fit.source).toBe('Measured barrel');
        expect(fit.depth).toBeCloseTo(0.9816, 2);
      }
    }
  },
  90000,
);

itWithModels(
  'keeps the protected Gallant head and declines a mismatched or obscured flamer preview',
  async () => {
    const print = await fixture();
    const { studio, board } = print;
    const digest = () => [
      surfaceDigest(studio.strip.surfaces),
      surfaceDigest(board.strip.surfaces),
    ];
    const before = digest();
    expect(pairedHeadOptic(print)).toBeDefined();
    const changed = (glint: boolean) =>
      board.strip.surfaces.map((s) => {
        if (s.group !== G.Upper) return s;
        if (glint)
          return s.material === M.Eye ? { ...s, material: M.Glint } : s;
        const positions = s.positions.slice();
        for (let k = 0; k < positions.length; k += 3) {
          if (
            Math.abs(positions[k] - 5.4464) < 0.8 &&
            Math.abs(positions[k + 2] - 44.132) < 0.7 &&
            positions[k + 1] > 5
          )
            positions[k] += 0.35;
        }
        return { ...s, positions };
      });
    for (const glint of [false, true]) {
      const strip = { ...board.strip, surfaces: changed(glint) };
      expect(
        pairedHeadOptic({ ...print, board: { ...board, strip } }),
      ).toBeUndefined();
    }
    expect(digest()).toEqual(before);
  },
  90000,
);

itWithModels(
  'requires both square emitter rims and keeps each real housing on its own arm section',
  async () => {
    const print = await fixture();
    const { geometry, stock, stockId } = print;
    const { roster, status } = stock.find((s) => s.id === stockId)!;
    const studio = print.studio.original,
      board = print.board.original;
    const strip = (body: typeof studio) =>
      stripGalleryWeapons(body, geometry, roster.loadout);
    const base = pairedInsetRacks(
      strip(studio),
      strip(board),
      geometry,
      status,
    )!;
    const before = [
      surfaceDigest(base.high.surfaces),
      surfaceDigest(base.low.surfaces),
    ];
    const check = (surfaces = base.low.surfaces, requirements = status) =>
      pairedArmClusters(
        { high: base.high, low: { ...base.low, surfaces } },
        {
          studio,
          board,
          geometry,
          roster,
          status: requirements,
          identified: true,
        },
      );
    const fit = check();
    expect(!!fit).toBe(true);
    for (const [original, clean, cut] of [
      [base.high, fit!.high, print.studio.cutPlan!],
      [base.low, fit!.low, print.board.cutPlan!],
    ] as const) {
      expect(clean.removals.filter((r) => r.location !== L.RIGHT_ARM)).toEqual(
        original.removals,
      );
      const bare = stripMesh(clean.surfaces, G.Upper);
      const source = stripMesh(original.surfaces, G.Upper);
      const lost = segmentBodySurfaces(
        clean.surfaces,
        sectionSubtree(S.RIGHT_UPPER_ARM, geometry.configuration),
        cut.refined,
      );
      const after = stripMesh(lost.surfaces, G.Upper);
      for (const z of [40.4744, 36.4107]) {
        const hit = (body: typeof bare, x: number) =>
          frontFace(body, undefined, x, z, 1).depth;
        expect(hit(source, 13.4719)).toBeGreaterThan(22.1);
        expect(hit(bare, 13.4719)).toBeCloseTo(21.3731, 3);
        // The removable side rails extend to x=14.935. Probe the
        // armored wall outside them on the same horizontal scan line.
        expect(hit(source, 15.25)).toBeGreaterThan(21);
        expect(hit(bare, 15.25)).toBe(hit(source, 15.25));
        expect(hit(after, 15.25)).toBeLessThan(10);
      }
      const eye = (body: typeof bare) =>
        frontFace(body, undefined, 5.45, 44.1, 1).depth;
      expect(eye(after)).toBeCloseTo(eye(source), 10);
    }
    let moved = 0;
    const shifted = base.low.surfaces.map((s) => {
      if (s.group !== G.Upper || s.material !== M.Weapon) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        const x = Math.abs(positions[i] - 13.4719),
          z = Math.abs(positions[i + 2] - 40.4744);
        if (
          Math.abs(x - 0.5703) < 0.005 &&
          Math.abs(z - 0.5703) < 0.005 &&
          Math.abs(positions[i + 1] - 22.3547) < 0.005
        ) {
          positions[i + 1] += 0.24;
          moved++;
        }
      }
      return { ...s, positions };
    });
    expect(moved).toBeGreaterThan(0);
    expect(check(shifted) === undefined).toBe(true);
    expect(
      check(undefined, {
        ...status,
        weapons: status.weapons.map((w) =>
          w.location === L.RIGHT_ARM ? { ...w, isRearMounted: true } : w,
        ),
      }) === undefined,
    ).toBe(true);
    expect([
      surfaceDigest(base.high.surfaces),
      surfaceDigest(base.low.surfaces),
    ]).toEqual(before);
  },
  90000,
);
