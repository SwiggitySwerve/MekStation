/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { type MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { confirmedArmStrips } from '../gallery/armBatteryProof';
import { pairedBarrel } from '../gallery/barrels';
import { pairedDiagonalBank } from '../gallery/diagonalBank';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { pairedSplitBattery } from '../gallery/splitBattery';
import { stripGalleryWeapons } from '../gallery/strip';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const print = galleryPrintFixture('fire-falcon-prime');

itWithModels(
  'checks every requested arm count, even when only one arm carries a battery',
  async () => {
    const { studio, board } = await galleryPrintFixture('shootist-st-8a')();
    const left = ({ strip }: typeof studio) => ({
      ...strip,
      removals: strip.removals.filter((r) => r.location === L.LEFT_ARM),
    });
    const high = left(studio),
      low = left(board);
    expect(confirmedArmStrips(high, low, [1, 0])).toBeDefined();
    expect(confirmedArmStrips(high, low, [0, 1])).toBeUndefined();
    expect(confirmedArmStrips(high, low)).toBeUndefined();
    const empty = { ...high, removals: [] };
    expect(confirmedArmStrips(empty, empty, [0, 0])).toBeUndefined();
  },
  30000,
);

itWithModels(
  'separates the Fire Falcon lower pair from the two smaller upper guns and measures its short opposite pulse laser',
  async () => {
    const { studio, board, score } = await print();
    expect(score).toMatchObject({ paired: 7, requested: 7, issues: 2 });
    for (const detail of [studio, board]) {
      expect(detail.strip.warnings).toEqual([
        'strip-inferred:Left Torso:front:two-fours',
      ]);
      const arms = detail.paired.filter(
        (r) => r.location === L.LEFT_ARM || r.location === L.RIGHT_ARM,
      );
      expect(arms).toHaveLength(5);
      for (const r of arms) {
        expect(frameErrors(r.axis!.frame)).toEqual([]);
        expect(r.kind).toBe('trim');
        expect(r.capTriangles).toBeGreaterThan(0);
        expect(r.removedTriangles).toBeGreaterThan(0);
        const opposite = r.location === L.LEFT_ARM;
        const small = r.center[2] > 44;
        expect(r.axis!.width).toBeCloseTo(
          opposite ? 3.195 : small ? 1.377 : 2.296,
          2,
        );
        expect(r.axis!.frame.forward[0]).toBeCloseTo(
          opposite ? -0.081 : 0.034,
          2,
        );
        if (!opposite) expect(r.axis!.frame.up[0]).toBeCloseTo(-0.22, 2);
        const heel = applyFrame(r.axis!.frame, [0, -r.axis!.reach, 0]);
        expect(heel[1]).toBeCloseTo(
          opposite ? 0.00581 : small ? 1.16831 : 1.89488,
          3,
        );
      }
    }
    const pair = confirmedArmStrips(studio.strip, board.strip, [1, 4]);
    expect(pair).toBeDefined();
    expect(
      confirmedArmStrips(
        studio.strip,
        { ...board.strip, surfaces: board.original },
        [1, 4],
      ),
    ).toBeUndefined();
    const supports = board.strip.removals.filter(
      (r) => r.location === L.RIGHT_ARM && r.center[2] > 44,
    );
    expect(supports).toHaveLength(2);
    for (const low of supports) {
      const high = studio.strip.removals.find(
        (r) => Math.abs(r.center[0] - low.center[0]) < 0.1 && r.center[2] > 44,
      )!;
      expect(low.axis).toBeUndefined();
      expect(low.supportAxis).toBeDefined();
      expect(pairedBarrel(low, high)).toEqual(high.axis);
      expect(pairedBarrel(high, low)).toBeUndefined();
    }
  },
  30000,
);

itWithModels(
  'keeps the original two cuts if a board bevel is chipped or the weapon order or facing changes',
  async () => {
    const { studio, board, stockId, geometry, stock } = await print();
    const { roster, status } = stock.find((s) => s.id === stockId)!;
    const stripped = pairedDiagonalBank(
      stripGalleryWeapons(studio.original, geometry, roster.loadout),
      stripGalleryWeapons(board.original, geometry, roster.loadout),
      geometry,
      status,
    )!;
    const fit = (source: typeof board.original, weapons = status.weapons) =>
      pairedSplitBattery(studio.original, source, stripped, geometry, {
        ...status,
        weapons,
      });
    const result = fit(board.original);
    expect(result).toBeDefined();
    for (const key of ['high', 'low'] as const) {
      const shoulders = (strip: typeof stripped.high) =>
        strip.removals.filter((r) => r.location === L.LEFT_TORSO);
      expect(shoulders(result![key])).toEqual(shoulders(stripped[key]));
    }
    let hits = 0;
    const damaged = board.original.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (
          Math.hypot(
            positions[i] - 14.35877,
            positions[i + 1] - 4.87172,
            positions[i + 2] - 43.56442,
          ) < 0.001
        ) {
          positions[i + 2] += 0.12;
          hits++;
        }
      }
      return { ...s, positions };
    });
    expect(hits).toBeGreaterThan(0);
    expect(fit(damaged)).toBeUndefined();
    const example = status.weapons.find((m) => m.location === L.RIGHT_ARM)!;
    expect(
      fit(
        board.original,
        status.weapons.map((m) =>
          m === example ? { ...m, isRearMounted: true } : m,
        ),
      ),
    ).toBeUndefined();
    expect(
      fit(board.original, status.weapons.slice().reverse()),
    ).toBeUndefined();
    expect(
      fit(
        board.original,
        status.weapons.filter((m) => m !== example),
      ),
    ).toBeUndefined();
    for (const src of [stripped.high, stripped.low])
      expect(src.removals).toHaveLength(4);
  },
  30000,
);

itWithModels(
  'assigns medium lasers below the small pair and keeps damage, registration and the shoulder review intact',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['fire-falcon-prime']);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      geometry: false,
      custom: false,
      sections: true,
      registration: true,
    });
    await expectListedGaps(record);
    expect(record.variants).toHaveLength(13);
    expect(row.clear).toBe(13 - listedVariants(record).length);
    for (const level of ['studio', 'board'] as const) {
      const measured = record.alignment.filter(
        (a) => a.level === level && a.instanceId?.includes('-laser:'),
      );
      expect(measured).toHaveLength(5);
      for (const m of measured) {
        expect(m.source).toBe('Measured barrel');
        expect(m.issue).toBeUndefined();
        const pulse = m.instanceId?.includes('pulse');
        const upper = m.instanceId?.includes('small');
        const { style } = record.levels[level].stockPlacements.find(
          (p) => p.instanceId === m.instanceId,
        )!;
        expect(style).toBe(
          pulse ? 'pulse.s2' : upper ? 'laser.er.s1' : 'laser.er.s2',
        );
        expect(m.width).toBeCloseTo(
          gunExtents(style, level as MountLevel, {
            tonnage: job.body.tonnage,
            chassisId: record.levels[level].table.chassisId,
          }).width,
          4,
        );
        const extent = pulse ? 2.93 : upper ? 3.73 : 4.75;
        expect(Math.abs(m.depth! - extent)).toBeLessThan(0.06);
      }
      const r = record.levels[level];
      // A table-size LRM 10 does not fit under the empty plate.
      expect(r.customIssues).toEqual([
        'blocked:lt-front[0]',
        'collision:lt-front[0]/lt-front-2[plate0]',
      ]);
      expect(r.probeIssues).toEqual([]);
      expect(r.damage.lost).toContain('probe-Left Arm-front');
      expect(r.damage.surviving).toContain('probe-Right Arm-front');
      expect(r.warnings).toContain('strip-inferred:Left Torso:front:two-fours');
    }
  },
  90000,
);
