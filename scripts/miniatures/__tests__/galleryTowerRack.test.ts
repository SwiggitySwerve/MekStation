/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { lipHeight } from '../gallery/launcherClearance';
import { prepareBody } from '../gallery/prepare';
import { stripGalleryWeapons } from '../gallery/strip';
import { pairedTowerRack } from '../gallery/towerRack';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'keeps a real recess inside the Anzu tower even where the board shroud crosses a printed opening',
  async () => {
    const print = await galleryPrintFixture('anzu-zu-g60')();
    for (const { strip, paired } of [print.studio, print.board]) {
      const root = paired.find((r) => r.location === L.LEFT_TORSO)!;
      const lip = root.face!;
      // The lip is 0.13967 units above the liner seat. The fitted dark
      // floors sit 0.06202 units back from it. A front-only check misses
      // the shroud at the upper, outboard aperture of the simplified mesh.
      expect(root.reach).toBeCloseTo(0.13967, 4);
      if (strip === print.board.strip) {
        expect(print.board.socketSource).toBeDefined();
        expect(
          lipHeight(lip, print.board.socketSource!, -0.0621)?.blocked,
        ).toBe(true);
      }
      expect(lipHeight(lip, strip.surfaces, -0.0621)?.blocked).toBe(false);
    }
  },
  60000,
);

itWithModels(
  'rejects a shifted second plate or protected paint without modifying either input',
  async () => {
    const print = await galleryPrintFixture('anzu-zu-g60')();
    const { status, roster } = print.stock.find((s) => s.id === print.stockId)!;
    const [high, low] = [print.studio, print.board].map((level) =>
      stripGalleryWeapons(level.original, print.geometry, roster.loadout),
    );
    const before = [high, low].map((s) => surfaceDigest(s.surfaces));
    const fit = (board: typeof low) =>
      pairedTowerRack(high, board, print.geometry, status);
    const pair = fit(low)!;
    expect(pair.high.removals).toHaveLength(4);
    expect(pair.low.removals).toHaveLength(4);
    const protectedHash = (s: typeof low) =>
      surfaceDigest(
        s.surfaces.filter(
          (p) => p.material === M.Eye || p.material === M.Helmet,
        ),
      );
    for (const [a, b] of [
      [high, pair.high],
      [low, pair.low],
    ]) {
      expect(protectedHash(a)).toEqual(protectedHash(b));
      expect(b.removals.slice(0, 3)).toEqual(a.removals);
    }
    expect(
      fit({
        ...low,
        surfaces: low.surfaces.map((s) =>
          s.material === M.Helmet ? { ...s, material: M.Glint } : s,
        ),
      }),
    ).toBeUndefined();
    expect(
      fit({
        ...low,
        surfaces: low.surfaces.map((s) => ({
          ...s,
          positions: s.positions.map((v, i) => (i % 3 ? v : v - 0.07)),
        })),
      }),
    ).toBeUndefined();
    expect(
      fit({ ...low, warnings: [...low.warnings, 'second unresolved mount'] }),
    ).toBeUndefined();
    expect([high, low].map((s) => surfaceDigest(s.surfaces))).toEqual(before);
  },
  60000,
);

itWithModels(
  'places the Anzu LRM on the sloping ten-tube tower at both detail levels',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['anzu-zu-g60']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('anzu-zu-g60');
    expect(record.checks.paired).toBe(4);
    expect(record.checks).toMatchObject({
      removals: true,
      sections: true,
      custom: true,
      registration: true,
    });
    expect(record.review).toEqual([]);
    expect(record.approved).toBe(false);
    for (const level of ['studio', 'board'] as const) {
      const item = record.levels[level];
      const bank = item.removals.find((r) => r.location === L.LEFT_TORSO)!;
      expect(bank.kind).toBe('wells');
      expect(bank.removedTriangles).toBeGreaterThan(bank.capTriangles);
      expect(bank.capTriangles).toBeGreaterThan(0);
      expect(bank.openings).toBe(10);
      const seat = item.table.hardpoints.find((s) => s.id === 'lt-front')!;
      const face = seat.podFace!;
      const profile = face.profile!;
      expect(profile.wells).toHaveLength(10);
      // The repaired liner clears every replacement pattern at its
      // full fitted depth. No individual tube needs a shortened return.
      expect(profile.boreLimits).toBeUndefined();
      const frame = seat.anchor.rest;
      const flank = item.table.sectionCuts!.find(
        (c) =>
          c.section === S.LEFT_TORSO && c.mode === SectionCutMode.CLIP_AND_CAP,
      )!;
      expect(flank.plane.point[0]).toBeCloseTo(
        Math.max(
          ...profile.outline.map(
            ([x, z]) => applyFrame(frame, [x, face.front, z])[0],
          ),
        ),
        3,
      );
      expect(frame.forward[2]).toBeCloseTo(-0.08716, 4);
      expect(face.width * frame.scale).toBeCloseTo(4.2831, 2);
      expect(face.height * frame.scale).toBeCloseTo(7.4489, 2);
      const mouths = profile.wells!.map((w) =>
        applyFrame(frame, [w.x, face.front, w.z]),
      );
      for (const [x, count] of [
        [-6.749, 3],
        [-5.259, 4],
        [-3.769, 3],
      ] as const) {
        const column = mouths.filter((p) => Math.abs(p[0] - x) < 0.01);
        expect(column).toHaveLength(count);
        for (const p of column)
          expect(
            p[1] * Math.cos(Math.PI / 36) - p[2] * Math.sin(Math.PI / 36),
          ).toBeCloseTo(1.20867, 3);
      }
      expect(item.registrationIssues).toEqual([]);
      expect(item.sectionIssues).toEqual([]);
      expect(item.warnings).toEqual([]);
      expect(item.issues).toEqual([]);
      expect(item.customIssues).toEqual([]);
      expect(item.probeIssues).toEqual([]);
    }
    expect(record.variants).toHaveLength(2);
    await expectListedGaps(record);
  },
  60000,
);
