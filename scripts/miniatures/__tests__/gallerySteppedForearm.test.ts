/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { confirmedArmStrips } from '../gallery/armBatteryProof';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { pairedSteppedForearm } from '../gallery/steppedForearm';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'super-wasp-wsp-2a-x';
const print = galleryPrintFixture(id);
itWithModels(
  'matches both independent pitched medium lasers in the Super Wasp stepped forearm without losing its leg rack',
  async () => {
    const { studio, board, score } = await print();
    expect(score).toMatchObject({ identified: false, paired: 3, requested: 3 });
    expect(confirmedArmStrips(studio.strip, board.strip, [0, 2])).toBeDefined();
    for (const detail of [studio, board]) {
      const arm = detail.paired
        .filter((r) => r.location === L.RIGHT_ARM)
        .sort((a, b) => b.center[2] - a.center[2]);
      expect(arm).toHaveLength(2);
      const [a, b] = arm;
      expect(a.center[1] - b.center[1]).toBeCloseTo(2.02, 1);
      for (const r of arm) {
        expect(r.kind).toBe('shell');
        expect(r.axis!.width).toBeCloseTo(1.74, 2);
        expect(r.axis!.frame.forward[2]).toBeCloseTo(-0.07238, 3);
        const p = applyFrame(r.axis!.frame, [0, -r.axis!.reach, 0]);
        expect(Math.hypot(...p.map((n, i) => n - r.center[i]))).toBeLessThan(
          0.05,
        );
      }
      expect(detail.strip.warnings).not.toContain(
        'strip-unresolved:Right Arm:front:0/2',
      );
      expect(
        detail.paired.find((r) => r.location === L.LEFT_LEG)?.face?.wells,
      ).toHaveLength(2);
    }
  },
  60000,
);

itWithModels(
  'refuses an unmatched insert, a hand on the weapon arm or a rear-facing laser',
  async () => {
    const { studio, board, geometry, stock, stockId } = await print();
    const { status, roster } = stock.find((row) => row.id === stockId)!;
    const high = stripGalleryWeapons(studio.original, geometry, roster.loadout);
    const low = stripGalleryWeapons(board.original, geometry, roster.loadout);
    const match = pairedSteppedForearm({ high, low }, geometry, status);
    // Only the two exposed lenses are removals on the weapon arm.
    expect(
      match?.high.removals.filter((r) => r.location === L.RIGHT_ARM),
    ).toHaveLength(2);
    expect(
      pairedSteppedForearm(
        { high, low: { ...low, surfaces: match!.low.surfaces } },
        geometry,
        status,
      ),
    ).toBeUndefined();
    expect(
      pairedSteppedForearm(
        { high, low },
        { ...geometry, sections: [...geometry.sections, S.RIGHT_HAND] },
        status,
      ),
    ).toBeUndefined();
    const weapons = status.weapons.map((w) =>
      w.location === L.RIGHT_ARM ? { ...w, isRearMounted: true } : w,
    );
    expect(
      pairedSteppedForearm({ high, low }, geometry, { ...status, weapons }),
    ).toBeUndefined();
  },
  60000,
);

itWithModels(
  'gives the two stock lasers separate seats and keeps the unlabeled appearance under review',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    await expectListedGaps(record);
    expect(row.variants).toBe(1);
    expect(row.clear).toBe(1 - listedVariants(record).length);
    expect(record.checks).toMatchObject({
      geometry: false,
      registration: true,
      sections: true,
      custom: false,
    });
    expect(row.issues).toContain('strip-unlabeled:super-wasp-standard');
    for (const level of LEVELS) {
      const r = record.levels[level];
      const guns = r.stockPlacements.filter((p) => p.style === 'laser.s2');
      expect(new Set(guns.map((p) => p.hardpointId)).size).toBe(2);
      const [upper, lower] = r.table.hardpoints
        .filter((s) => guns.some((p) => p.hardpointId === s.id))
        .sort((a, b) => b.anchor.rest.origin[2] - a.anchor.rest.origin[2]);
      for (const seat of [upper, lower]) {
        const fit = seat.barrelFit!;
        expect((fit.front - HEEL_INSET) * seat.anchor.rest.scale).toBeCloseTo(
          seat === upper ? 0.19324 : 0.1825,
          4,
        );
        expect(fit.width * seat.anchor.rest.scale).toBeCloseTo(1.74017, 4);
      }
      // A replacement takes the table thickness and the artist's muzzle.
      const sizing = { tonnage: record.tonnage };
      const nozzle = transformByFrame(
        seatHardware(lower, ['flamer.s1'], level, sizing).weapons[0],
        invertFrame({ ...lower.anchor.rest, scale: 1 }),
      );
      const { lo, hi } = groupBounds(nozzle, G.Upper);
      const table = gunExtents('flamer.s1', level, sizing);
      expect(hi[0] - lo[0]).toBeCloseTo(table.width, 4);
      expect(lo[1]).toBeCloseTo(0, 4);
      expect(hi[1]).toBeCloseTo(
        lower.barrelFit!.front * lower.anchor.rest.scale,
        4,
      );
      // The pilot jet extends beyond the main bell. Probe the center and
      // both lips, because the tip length alone does not show the bell.
      const mesh = stripMesh(nozzle, G.Upper);
      const front = (x: number) => frontFace(mesh, undefined, x, 0, 1).depth;
      const center = front(0);
      for (const sign of [-1, 1]) {
        const lip = front(sign * table.width * 0.36);
        expect(lip).toBeGreaterThan(center);
        expect(lip).toBeLessThan(hi[1]);
      }
      // The lower laser stands behind its own rim at both levels.
      expect(r.customIssues).toEqual(['blocked:ra-front[0]']);
      expect(r.probeIssues).toEqual(['blocked:ra-front[0]']);
      expect(r.registrationIssues).toEqual([]);
    }
  },
  90000,
);
