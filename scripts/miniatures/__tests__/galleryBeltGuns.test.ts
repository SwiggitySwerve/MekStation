/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedBeltGuns } from '../gallery/beltGuns';
import { beltRacks } from '../gallery/beltSeats';
import { readGalleryJobs } from '../gallery/inputs';
import { pairedLegLaunchers } from '../gallery/legLaunchers';
import { prepareBody } from '../gallery/prepare';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 80;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
const id = 'hatamoto-kaeru-htm-35x';
const print = galleryPrintFixture(id);
async function prepare() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  return prepareBody(job, recipes, directory, false);
}
let cached: ReturnType<typeof prepare> | undefined;
const production = () => (cached ??= prepare());
itWithModels(
  'keeps an altered center insert and a rear-facing weapon out of the front bank',
  async () => {
    const { geometry, stock, stockId, studio, board } = await print();
    const { status, roster } = stock.find((v) => v.id === stockId)!;
    const raw = [studio, board].map((v) =>
      stripGalleryWeapons(v.original, geometry, roster.loadout),
    );
    const base = pairedLegLaunchers(raw[0], raw[1], geometry, status)!;
    const initial = pairedBeltGuns(
      studio.original,
      board.original,
      base,
      geometry,
      status,
    );
    expect(initial?.axes.size).toBe(7);
    const sides = initial!.high.removals.filter(
      (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
    );
    expect(beltRacks(sides, 2.704)).toHaveLength(2);
    const here = sides.find((r) => r.location === L.LEFT_TORSO && !!r.axis)!;
    // Leave the launchers, their centers, and the remaining five roots
    // unchanged. The expanded waist shell alone crosses the chest wall.
    const intruding = sides.map((r) =>
      r === here ? { ...r, width: r.width * 3 } : r,
    );
    expect(beltRacks(intruding, 2.704)).toBeUndefined();
    const altered = {
      ...base,
      low: {
        ...base.low,
        removals: base.low.removals.map((r) =>
          r.location === L.CENTER_TORSO ? { ...r, width: r.width * 0.9 } : r,
        ),
      },
    };
    expect(
      !!pairedBeltGuns(
        studio.original,
        board.original,
        altered,
        geometry,
        status,
      ),
    ).toBe(false);
    const rear = {
      ...status,
      weapons: status.weapons.map((w) =>
        w.location === L.LEFT_ARM ? { ...w, isRearMounted: true } : w,
      ),
    };
    expect(
      !!pairedBeltGuns(studio.original, board.original, base, geometry, rear),
    ).toBe(false);
  },
  60000,
);
itWithModels(
  'restores the five staggered Kaeru waist lasers and follows both snub PPCs in the artist pose',
  async () => {
    const { record, row } = await production();
    expect(record.modelId).toBe('hatamoto-kaeru-htm-35k');
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 11,
      requested: 11,
      sections: true,
      registration: true,
      custom: false,
    });
    // Known contacts at the table size; they go away with more points.
    // The probe's waist laser reaches the cover behind the chest gun.
    for (const level of [MountLevel.Studio, MountLevel.Board])
      expect(record.levels[level].probeIssues).toEqual([
        'collision:rt-front[plate0]/rt-front-2[0]',
      ]);
    // Both stock sisters carry chest racks which now touch the waist lasers.
    expect(row.issues).toEqual([
      'studio:collision:rt-front[plate0]/rt-front-2[0]',
      'board:collision:rt-front[plate0]/rt-front-2[0]',
      ...['hatamoto-kaeru-htm-35k', 'hatamoto-kaeru-htm-35x'].flatMap((unit) =>
        ['studio', 'board'].flatMap((level) =>
          ['lt', 'rt'].map(
            (side) =>
              `${unit}:${level}:collision:${side}-front[0]/${side}-front-2[0]`,
          ),
        ),
      ),
    ]);
    expect(row.clear).toBe(0);
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { table, stockPlacements, warnings, removals } =
        record.levels[level];
      expect(warnings).toEqual([]);
      expect(removals.filter((r) => r.legCassette)).toHaveLength(2);
      expect(new Set(stockPlacements.map((p) => p.hardpointId)).size).toBe(11);
      const lasers = table.hardpoints.filter((s) =>
        stockPlacements.some(
          (p) => p.style === 'laser.s2' && p.hardpointId === s.id,
        ),
      );
      expect(lasers).toHaveLength(5);
      for (const s of lasers) {
        const { scale } = s.anchor.rest;
        const fit = s.barrelFit!;
        expect(fit.width * scale).toBeCloseTo(1.591, 1);
        expect(fit.height * scale).toBeCloseTo(1.591, 1);
        const [x, y, z] = applyFrame(s.anchor.rest, [0, fit.front, 0]);
        if (s.location === L.CENTER_TORSO) {
          expect(Math.hypot(x, y - 6.562, z - 32.056)).toBeLessThan(0.05);
          expect((fit.front - HEEL_INSET) * scale).toBeCloseTo(1.121, 1);
        } else {
          expect(x).toBeCloseTo(
            s.location === L.LEFT_TORSO ? -4.773 : 4.773,
            1,
          );
          expect(
            Math.min(
              Math.hypot(y - 8.307, z - 27.581),
              Math.hypot(y - 9.302, z - 29.57),
            ),
          ).toBeLessThan(0.08);
        }
      }
      for (const location of [L.LEFT_ARM, L.RIGHT_ARM]) {
        const s = table.hardpoints.find((h) => h.location === location)!;
        const { forward, scale } = s.anchor.rest;
        expect(
          (Math.atan2(forward[0], forward[1]) * 180) / Math.PI,
        ).toBeCloseTo(location === L.LEFT_ARM ? 4.55 : -8.64, 1);
        expect(s.barrelFit!.width * scale).toBeCloseTo(1.894, 1);
        expect((s.barrelFit!.front - HEEL_INSET) * scale).toBeCloseTo(4.9, 1);
      }
    }
    expect((await print()).asset.id).toBe(record.modelId);
  },
  120000,
);

itWithModels(
  'takes the complete inboard fist without taking its separate forearm weapon',
  async () => {
    const { record } = await production();
    const p = await print();
    const { roster } = p.stock.find((v) => v.id === p.stockId)!;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { table } = record.levels[level];
      const body = p[level].strip.surfaces;
      const source = {
        tonnage: TONNAGE,
        bodySurfaces: body,
        table,
        level,
        assetId: p.asset.id,
        loadout: roster.loadout,
      };
      for (const [sign, loc, arm, forearm, hand] of [
        [-1, L.LEFT_ARM, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND],
        [1, L.RIGHT_ARM, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND],
      ] as const) {
        const seat = table.hardpoints.find((s) => s.location === loc)!;
        const fingers = (surfaces: typeof body) =>
          stripMesh(surfaces, G.Upper).shells.filter(
            (s) =>
              sign * (sign < 0 ? s.hi : s.lo)[0] > 6 &&
              sign * (sign < 0 ? s.lo : s.hi)[0] < 12 &&
              s.lo[1] > 11,
          );
        expect(fingers(body).length).toBeGreaterThan(10);
        let removed = 0;
        for (const id of [hand, forearm, arm]) {
          const omittedSections = sectionSubtree(id, table.configuration);
          const result = segmentBodySurfaces(
            body,
            omittedSections,
            table.sectionCuts!,
          );
          expect(fingers(result.surfaces).length).toBe(0);
          expect(result.capTriangles).toBe(0);
          expect(result.removedTriangles).toBeGreaterThan(removed);
          removed = result.removedTriangles;
          const { placements } = assembleCustomMount({
            ...source,
            omittedSections,
          });
          expect(placements.some((q) => q.hardpointId === seat.id)).toBe(
            id === hand,
          );
          expect(placements).toHaveLength(id === hand ? 11 : 10);
        }
        expect(seat.section).toBe(forearm);
      }
    }
  },
  120000,
);
