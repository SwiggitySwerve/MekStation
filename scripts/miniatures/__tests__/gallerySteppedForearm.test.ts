/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { fittedBarrelSize } from '@/components/gameplay/miniatureAssets/fitBarrel';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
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
    expect(match?.high.removals.filter((r) => r.steppedLens)).toHaveLength(2);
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
    expect(row.clear).toBe(1);
    expect(record.checks).toMatchObject({
      geometry: false,
      registration: true,
      sections: true,
      custom: true,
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
        expect(fittedBarrelSize(fit, 'laser.s3').front).toBe(fit.front);
      }
      expect(upper.barrelFit?.rim).toBeUndefined();
      const { width, height, rim } = lower.barrelFit!;
      expect(rim?.styles).toEqual(['laser.s2']);
      if (!rim) throw Error('Missing lower laser rim');
      const exposure = (rim.front - HEEL_INSET) * lower.anchor.rest.scale;
      expect(exposure).toBeCloseTo(level === 'studio' ? 0.68675 : 0.66404, 4);
      // The pilot jet extends beyond the main bell. Probe the center and
      // both lips separately so a buried nozzle cannot pass on tip length.
      const nozzle = transformByFrame(
        seatHardware(lower, ['flamer.s1'], level).weapons[0],
        invertFrame(lower.anchor.rest),
      );
      const diameter = Math.min(width, height);
      const { lo, hi } = groupBounds(nozzle, G.Upper);
      expect(lo[1]).toBeCloseTo(0, 4);
      expect(hi[1]).toBeCloseTo(diameter, 4);
      const mesh = stripMesh(nozzle, G.Upper);
      const front = (x: number) => frontFace(mesh, undefined, x, 0, 1).depth;
      const center = front(0);
      expect(center).toBeGreaterThan(rim.front);
      for (const sign of [-1, 1]) {
        const lip = front(sign * diameter * 0.16);
        expect(lip).toBeGreaterThan(center);
        expect(lip).toBeLessThan(hi[1]);
      }
      expect(r.customIssues).toEqual([]);
      expect(r.probeIssues).toEqual([]);
      expect(r.registrationIssues).toEqual([]);
    }
  },
  90000,
);
