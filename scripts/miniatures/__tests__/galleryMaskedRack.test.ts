import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons/styles';

/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ILauncherOutline } from '../gallery/launcherOutline';

import { panelTopology } from '../gallery/chestWells';
import { galleryCutPlan } from '../gallery/cuts';
import { clearArmShards } from '../gallery/cutsShard';
import { readGalleryJobs } from '../gallery/inputs';
import { pairedMaskedRack } from '../gallery/maskedRack';
import { measureLevel } from '../gallery/measure';
import { repairLegs } from '../gallery/repairLegs';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh } from '../gallery/stripMesh';
import { wellGraph } from '../gallery/stripWells';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { missingArmRacks } from './orionArmRacks.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'orion-on1-k';
const load = galleryPrintFixture(id);

/** Measure the actual sleeve rings in the original plate frame. The
 * diagonal shield edge is not the row axis of the exposed openings. */
function shoulderRows(
  seat: ISeatHardpoint,
  level: MountLevel,
  lip: ILauncherOutline,
  tonnage: number,
) {
  const original = invertFrame(lip.frame);
  const mouths = (style: ModuleStyle) => {
    const [parts] = seatHardware(seat, [style], level, { tonnage }).weapons;
    const mesh = stripMesh(
      parts.filter((p) => p.material === M.Weapon),
      G.Upper,
    );
    const points = wellGraph(mesh).points.map((p) =>
      applyFrame(original, p.toArray()),
    );
    return mesh.shells.map(({ triangles }) => {
      const corners = new Set(
        triangles.flatMap((f) =>
          Array.from(mesh.indices.subarray(3 * f, 3 * f + 3)),
        ),
      );
      const vertices = Array.from(corners, (i) => points[i]);
      expect(Math.max(...vertices.map((p) => p[1]))).toBeCloseTo(0, 4);
      const front = vertices.filter((p) => Math.abs(p[1]) < 1e-5);
      const mean = (k: number) =>
        front.reduce((sum, p) => sum + p[k], 0) / front.length;
      const x = mean(0),
        z = mean(2);
      return {
        x,
        z,
        radius: Math.max(...front.map(([u, , v]) => Math.hypot(u - x, v - z))),
      };
    });
  };
  const stock = mouths('missile.lrm.s2.r15');
  expect(stock).toHaveLength(15);
  for (const { x, z } of lip.wells!) {
    expect(
      stock.filter((p) => Math.hypot(x - p.x, z - p.z) < 1e-5),
    ).toHaveLength(1);
  }
  const custom = mouths('missile.lrm.s3.r20');
  expect(custom).toHaveLength(20);
  // A torso LRM 5 uses five across. The artist bank already has a row
  // that meets this rule, even though the shield slopes across it.
  const five = mouths('missile.lrm.s1.r5');
  expect(five).toHaveLength(5);
  expect(
    Math.max(...five.map((p) => p.z)) - Math.min(...five.map((p) => p.z)),
  ).toBeLessThan(0.002);
  for (const { x, z } of five)
    expect(stock.some((p) => Math.hypot(x - p.x, z - p.z) < 1e-5)).toBe(true);
  const small = mouths('missile.srm.s1.r2');
  expect(small).toHaveLength(2);
  expect(Math.abs(small[0].z - small[1].z)).toBeLessThan(0.002);
  const ten = mouths('missile.lrm.s2.r10');
  expect(ten).toHaveLength(10);
  expect(
    ten.some((a) => ten.filter((b) => Math.abs(a.z - b.z) < 0.002).length >= 3),
  ).toBe(true);
  // The shield's highest point is 0.11967 model units behind the
  // replacement lip. The dark ends must clear it even on the larger grid.
  for (const style of ['missile.mrm.s3.r30', 'missile.mrm.s3.r40'] as const) {
    const [parts] = seatHardware(seat, [style], level, { tonnage }).weapons;
    const frame = stripMesh(
      parts.filter((p) => p.material === M.Frame),
      G.Upper,
    );
    const darkEnd = Math.max(
      ...wellGraph(frame).points.map(
        (p) => applyFrame(original, p.toArray())[1],
      ),
    );
    expect(-darkEnd).toBeGreaterThan(0);
    expect(-darkEnd).toBeLessThan(0.11967);
  }
  expect(lip.shieldClearance).toBeCloseTo(0.11967, 4);
  expect(
    seat.podFace!.profile!.shieldClearance! * seat.anchor.rest.scale,
  ).toBeCloseTo(lip.shieldClearance!, 6);
  return {
    level,
    widestRow: Math.max(
      ...custom.map(
        (a) => custom.filter((b) => Math.abs(a.z - b.z) < 0.002).length,
      ),
    ),
    fillsPlate: custom.every((p) => p.radius > 0.4),
  };
}

itWithModels(
  'pairs the exposed Orion shoulder wells independently from the smaller chest insert',
  async () => {
    const print = await load();
    expect(print.score).toMatchObject({
      identified: true,
      paired: 5,
      requested: 5,
      issues: 0,
    });
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { paired, strip } = print[level];
      const left = paired.filter((p) => p.location === L.LEFT_TORSO);
      expect(left).toHaveLength(2);
      const shoulder = left.find((p) => p.openings === 15)!;
      const chest = left.find((p) => p.openings === 4)!;
      expect(shoulder.kind).toBe('wells');
      expect(shoulder.face?.wells).toHaveLength(15);
      expect(shoulder.face!.frame.forward[2]).toBeGreaterThan(0.3);
      expect(shoulder.capTriangles).toBeGreaterThan(0);
      expect(chest.kind).toBe('wells');
      expect(chest.capTriangles).toBeGreaterThan(0);
      if (level === MountLevel.Board) {
        // Decimation sealed one pocket onto the plate along a four-face edge.
        // The sealed interior should leave with the other fourteen bores.
        const multiplicity = (surfaces: typeof strip.surfaces) => {
          const mesh = stripMesh(surfaces, G.Upper);
          const { at, edges } = panelTopology(wellGraph(mesh));
          const [x, , z] = shoulder.center;
          const plates = mesh.shells.filter(
            ({ lo, hi }) =>
              lo[0] < x && hi[0] > x && lo[2] < z && hi[2] > z && lo[1] > 0,
          );
          expect(plates).toHaveLength(1);
          return Math.max(
            ...plates[0].triangles
              .flatMap(edges)
              .map(([a, b]) => at(a, b).length),
          );
        };
        expect(multiplicity(print[level].original)).toBe(4);
        expect(multiplicity(strip.surfaces)).toBe(2);
      }
      expect(chest.face?.wells).toHaveLength(4);
      expect(chest.face?.shieldClearance).toBeUndefined();
      expect(chest.center[2]).toBeLessThan(
        shoulder.center[2] - shoulder.height / 2,
      );
      expect(strip.warnings).toEqual([]);
      for (const location of [L.LEFT_ARM, L.RIGHT_ARM, L.RIGHT_TORSO]) {
        const roots = paired.filter((r) => r.location === location);
        expect(roots).toHaveLength(1);
        const [root] = roots;
        expect(root.axis?.frame.forward[1]).toBeGreaterThan(0.99);
        if (location === L.RIGHT_TORSO) {
          expect(root.kind).toBe('shell');
          expect(root.center[2]).toBeLessThan(shoulder.center[2]);
          expect(root.axis!.frame.origin[1]).toBeCloseTo(12.35, 1);
          expect(root.axis!.frame.origin[2]).toBeCloseTo(37.83, 1);
        } else {
          expect(root.kind).toBe('wells');
          expect(root.capTriangles).toBeGreaterThan(0);
          expect(root.axis!.frame.origin[1]).toBeGreaterThan(17.7);
          expect(root.center[2]).toBeCloseTo(29.5, 0);
        }
      }
    }
  },
  30000,
);

itWithModels(
  'preserves unrelated warnings and rejects a missing launcher or a mismatched board plate',
  async () => {
    const { geometry, stock, stockId, studio, board } = await load();
    const { status, roster } = stock.find((row) => row.id === stockId)!;
    const original = studio.original;
    const high = stripGalleryWeapons(original, geometry, roster.loadout);
    const low = stripGalleryWeapons(board.original, geometry, roster.loadout);
    const warning = 'source-unrelated';
    const marked = { ...low, warnings: [...low.warnings, warning] };
    const fit = pairedMaskedRack(high, marked, geometry, status, original);
    expect(fit?.low.warnings).toEqual([warning]);
    expect(fit?.high.warnings).toEqual([]);
    const changed = {
      ...status,
      weapons: status.weapons.filter((w) => w.style !== 'missile.srm.s1.r4'),
    };
    expect(
      pairedMaskedRack(high, low, geometry, changed, original),
    ).toBeUndefined();
    // A similar envelope without the board's blind floors is insufficient.
    const blank = { ...low, surfaces: board.strip.surfaces };
    expect(
      pairedMaskedRack(high, blank, geometry, status, original),
    ).toBeUndefined();
  },
  30000,
);

itWithModels(
  'requires both plates and follows the artist joints without cutting open the armor',
  async () => {
    const print = await load();
    const { geometry } = print;
    const { configuration } = geometry;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { strip, paired } = print[level];
      const { refined } = galleryCutPlan(strip.surfaces, geometry);
      const { surfaces, cuts } = repairLegs(
        strip.surfaces,
        refined,
        configuration,
      )!;
      const fitted = clearArmShards(surfaces, cuts, configuration, paired);
      for (const section of [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM]) {
        const selectors = fitted.filter((c) => c.section === section);
        expect(selectors).toHaveLength(2);
        for (const socket of selectors) {
          const pivot = segmentBodySurfaces(surfaces, [section], [socket]);
          expect(pivot.removedTriangles).toBeGreaterThan(0);
        }
      }
      for (const id of [
        S.LEFT_TORSO,
        S.RIGHT_TORSO,
        S.LEFT_UPPER_ARM,
        S.LEFT_FOREARM,
        S.RIGHT_FOREARM,
        S.LEFT_SHIN,
        S.RIGHT_SHIN,
        S.LEFT_FOOT,
        S.RIGHT_FOOT,
      ]) {
        const omitted = sectionSubtree(id, configuration);
        const active = fitted.filter((c) => omitted.includes(c.section));
        // The right elbow and its forward sleeve share one casting.
        // Its bounded cut is needed only for isolated forearm loss.
        const fused = id === S.RIGHT_FOREARM;
        expect(active.find((c) => c.section === id)?.mode).toBe(
          fused ? Mode.CLIP_AND_CAP : Mode.REMOVE_SHELLS,
        );
        const lost = segmentBodySurfaces(surfaces, omitted, active);
        expect(lost.removedTriangles).toBeGreaterThan(0);
        if (fused) expect(lost.capTriangles).toBeGreaterThan(0);
        else expect(lost.capTriangles).toBe(0);
        expect(countOpenSeams(surfaces, lost.surfaces, active)).toBe(0);
      }
      const without = clearArmShards(
        surfaces,
        cuts,
        configuration,
        paired.filter((r) => r.openings !== 4),
      );
      expect(without.find((c) => c.section === S.LEFT_TORSO)?.mode).toBe(
        Mode.CLIP_AND_CAP,
      );
    }
  },
  90000,
);

itWithModels(
  'keeps both launchers seated and verifies the Orion torso, forearms, knees and ankles',
  async () => {
    const print = await load();
    const { geometry, asset, stockId, stock } = print;
    const { body } = readGalleryJobs([id]).jobs[0];
    const loadouts = stock.map((row) => row.roster.loadout);
    const banks = [];
    let reference: readonly ISeatHardpoint[] | undefined;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { record, stockIssues } = await measureLevel(
        { asset, geometry, body, stockId, loadouts, views: false },
        level,
        print[level],
        reference,
      );
      const { table, stockPlacements } = record;
      const mounted = stockPlacements.filter((p) =>
        p.instanceId.includes('Left Torso'),
      );
      expect(mounted).toHaveLength(2);
      expect(new Set(mounted.map((p) => p.hardpointId)).size).toBe(2);
      for (const p of mounted) {
        const seat = table.hardpoints.find((s) => s.id === p.hardpointId)!;
        expect(seat.podFace?.profile?.wells).toHaveLength(
          p.instanceId.includes('srm-4') ? 4 : 15,
        );
        expect(seat.emptyCover).toBeDefined();
        if (seat.podFace!.profile!.wells!.length === 15)
          banks.push(
            shoulderRows(
              seat,
              level,
              print[level].paired.find((r) => r.openings === 15)!.face!,
              body.tonnage,
            ),
          );
      }
      for (const [location, section] of [
        [L.LEFT_ARM, S.LEFT_FOREARM],
        [L.RIGHT_ARM, S.RIGHT_FOREARM],
        [L.RIGHT_TORSO, S.RIGHT_TORSO],
      ] as const) {
        const weapon = stockPlacements.find((p) =>
          p.instanceId.includes(location),
        )!;
        expect(weapon.section).toBe(section);
        const seat = table.hardpoints.find((s) => s.id === weapon.hardpointId)!;
        expect(seat.barrelFit).toBeDefined();
        expect(seat.barrelFit!.estimated).toBeUndefined();
        if (location === L.RIGHT_TORSO) {
          expect(seat.barrelFit!.socketRadius).toBeUndefined();
        } else {
          // Both meshes use the corroborated studio axis. The simplified
          // board rim has its own slightly different raw width.
          const socket = print.studio.paired.find(
            (r) => r.location === location,
          )!;
          expect(
            seat.barrelFit!.socketRadius! * seat.anchor.rest.scale,
          ).toBeCloseTo(socket.width * Math.SQRT1_2, 8);
        }
      }
      expect(record.registrationIssues).toEqual([]);
      expect(record.sectionIssues).toEqual([]);
      expect([
        ...record.issues,
        ...record.customIssues,
        ...record.probeIssues,
      ]).toEqual([]);
      expect(stockIssues).toHaveLength(body.variantIds.length);
      const racks = missingArmRacks(stock);
      expect(racks.flat()).toHaveLength(16);
      expect(stockIssues).toEqual(racks);
      reference = table.hardpoints;
    }
    expect(banks).toEqual([
      { level: MountLevel.Studio, widestRow: 5, fillsPlate: true },
      { level: MountLevel.Board, widestRow: 5, fillsPlate: true },
    ]);
  },
  180000,
);
