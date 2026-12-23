/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  rotation,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { connectedVertices } from '../articulation';
import { fitBladeArm } from '../gallery/bladeArm';
import { pairedBladePrint } from '../gallery/bladePrint';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { printedPartCheck } from '../gallery/printedParts';
import { seatContact } from '../gallery/seats';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { shellTree } from '../gallery/stripShellGeometry';
import { crosses, meshTree } from '../mounts/checks';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'excalibur-exc-b1';
const print = galleryPrintFixture(id);
async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  return prepareBody(job, recipes, directory, false);
}
let candidate: ReturnType<typeof read> | undefined;
const result = () => (candidate ??= read());

itWithModels(
  'keeps the Excalibur Gauss on the outboard sleeve and the LRM in the tower without claiming a stock launcher match',
  async () => {
    const { record, row } = await result();
    expect(record.modelId).toBe('excalibur-standard');
    expect(record.selection.identified).toBe(false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      geometry: false,
      removals: false,
      paired: 2,
      requested: 4,
      registration: true,
      sections: true,
      // The trial loadouts put a flamer on the seat beside the blade.
      custom: false,
    });
    await expectListedGaps(record);
    expect(record.variants.length).toBe(9);
    expect(row.clear).toBe(
      record.variants.length - listedVariants(record).length,
    );
    const p = await print();
    for (const lv of [MountLevel.Studio, MountLevel.Board]) {
      const { table, stockPlacements, removals, warnings, surfaceHash } =
        record.levels[lv];
      const { original, strip } = p[lv];
      expect(surfaceHash).not.toBe(surfaceDigest(original));
      expect(surfaceHash).toBe(surfaceDigest(strip.surfaces));
      expect(removals.map((r) => r.location).sort()).toEqual([
        'Left Arm',
        'Right Arm',
      ]);
      expect(
        removals.every(
          (r) =>
            r.kind === 'trim' &&
            !r.axis &&
            r.capTriangles > 0 &&
            r.removedTriangles > r.capTriangles,
        ),
      ).toBe(true);
      expect(warnings).toContain('strip-unresolved:Left Torso:front:0/1');
      expect(warnings.some((w) => w.includes('Arm:front'))).toBe(false);
      const clean = stripMesh(strip.surfaces, G.Upper);
      expect(clean.shells).toHaveLength(1);
      const mesh = stripMesh(original, G.Upper);
      // A fitted replacement can intersect its own old barrel, passing
      // an attachment check even if the old muzzle was left in place.
      for (const [x, y, z] of [
        [21.1, 9.816, 19.402],
        [-35.606, 7.583, 34.537],
      ]) {
        const rim = ({ indices, positions }: typeof mesh) =>
          indices.some(
            (i) =>
              Math.hypot(
                positions[3 * i] - x,
                positions[3 * i + 1] - y,
                positions[3 * i + 2] - z,
              ) < 0.64,
          );
        expect(rim(mesh)).toBe(true);
        expect(rim(clean)).toBe(false);
      }
      for (const z of [33.34, 35.24, 37.14, 39.04]) {
        expect(frontFace(mesh, undefined, -6.073, z, 1).depth).toBeCloseTo(
          -0.635,
          2,
        );
        expect(frontFace(clean, undefined, -6.073, z, 1).depth).toBeCloseTo(
          2.24,
          2,
        );
      }
      expect(warnings).toContain('strip-launcher:Left Torso:front:0/1');
      const seat = (style: string) =>
        table.hardpoints.find(
          (s) =>
            s.id ===
            stockPlacements.find((w) => w.style === style)?.hardpointId,
        )!;
      const gauss = seat('gauss.s2');
      expect(gauss.barrelFit?.estimated).toBe(true);
      expect(gauss.section).toBe(S.RIGHT_FOREARM);
      const {
        forward: [x, y, z],
      } = gauss.anchor.rest;
      expect((Math.atan2(x, y) * 180) / Math.PI).toBeCloseTo(22.5, 0);
      expect((Math.asin(z) * 180) / Math.PI).toBeCloseTo(-22.4, 0);
      const [gx, gy, gz] = applyFrame(gauss.anchor.rest, [
        0,
        gauss.barrelFit!.front,
        0,
      ]);
      const [cx, cy, cz] = seatContact(gauss);
      expect(Math.hypot(cx - 19.3, cy - 5.46, cz - 21.35)).toBeLessThan(0.12);
      expect(Math.hypot(gx - 21.1, gy - 9.816, gz - 19.402)).toBeLessThan(0.05);
      // Trace the blade backwards from its tip, independently of the
      // inferred gun orientation. A generic attachment test also accepts
      // a weapon stuck directly on the blade.
      const { positions, indices } = mesh;
      const pastWrist = (v: number) => positions[v * 3 + 1] > 8.25;
      const root = connectedVertices(positions.length / 3, indices, pastWrist);
      const tip = indices.find((i) => positions[i * 3 + 1] > 25.7)!;
      expect(tip).toBeDefined();
      const blade = mesh.shells[0].triangles.filter((t) => {
        const v = indices.subarray(t * 3, t * 3 + 3).find(pastWrist);
        return v !== undefined && root(v) === root(tip);
      });
      expect(blade.length).toBeGreaterThan(0);
      const sizing = { tonnage: record.tonnage, chassisId: table.chassisId };
      const sword = shellTree(mesh, 0, blade);
      const union = shellTree(clean, 0);
      const inTool = printedPartCheck(table.chassisId, strip.surfaces);
      const through = `collision:${gauss.id}[0]/printed-blade`;
      // One sleeve width outboard, the same guns pass the blade.
      const [right] = rotation(gauss.anchor.rest);
      const width = gauss.barrelFit!.width * gauss.anchor.rest.scale;
      const [ox, oy, oz] = gauss.anchor.rest.origin;
      const outboard = {
        ...gauss,
        anchor: {
          ...gauss.anchor,
          rest: {
            ...gauss.anchor.rest,
            origin: [
              ox + right[0] * width,
              oy + right[1] * width,
              oz + right[2] * width,
            ] as const,
          },
        },
      };
      for (const style of [
        'gauss.s2',
        'ppc.er.s2',
        'rotary.s1.r5',
        'flamer.s1',
      ] as const) {
        const gear = seatHardware(gauss, [style], lv, sizing);
        const gun = meshTree([...gear.supports, ...gear.weapons.flat()]);
        expect(crosses(gun, union)).toBe(true);
        // At table size the gun runs through the blade, and the check says so.
        const drawn = meshTree(gear.weapons.flat());
        expect(crosses(drawn, sword)).toBe(true);
        expect(inTool([{ id: `${gauss.id}[0]`, tree: drawn }])).toEqual([
          through,
        ]);
        const clear = meshTree(
          seatHardware(outboard, [style], lv, sizing).weapons.flat(),
        );
        expect(crosses(clear, sword)).toBe(false);
        expect(inTool([{ id: `${gauss.id}[0]`, tree: clear }])).toEqual([]);
      }
      // Every stock variant with a gun there carries that gap.
      const armed = record.variants.filter((v) =>
        v.weapons.some((w) => w.location === 'Right Arm' && !w.isRearMounted),
      );
      expect(armed.length).toBeGreaterThan(0);
      expect(record.levels[lv].probeIssues).toEqual([through]);
      expect(record.levels[lv].customIssues).toEqual([through]);
      for (const v of armed)
        expect(v[lv === MountLevel.Studio ? 'studio' : 'board']).toContain(
          through,
        );
      const rack = seat('missile.lrm.s3.r20');
      expect(rack.section).toBe(S.LEFT_TORSO);
      expect(rack.id).not.toBe(seat('machine-gun.ams.s1').id);
      expect(rack.emptyCover).toBeDefined();
      const [rx, ry, rz] = seatContact(rack);
      expect(Math.hypot(rx + 6.073, ry - 2.2, rz - 36.1)).toBeLessThan(0.12);
      expect(rack.podFace!.height * rack.anchor.rest.scale).toBeCloseTo(
        7.98,
        1,
      );
      expect(rack.podFace!.width * rack.anchor.rest.scale).toBeCloseTo(2.64, 1);
      for (const section of [
        S.LEFT_TORSO,
        S.RIGHT_UPPER_ARM,
        S.RIGHT_FOREARM,
      ]) {
        const omitted = sectionSubtree(section, p.geometry.configuration);
        const lost = segmentBodySurfaces(
          strip.surfaces,
          omitted,
          table.sectionCuts,
        ).surfaces;
        expect(stripMesh(lost, G.Upper).shells.length).toBe(1);
        const upper = groupBounds(lost, G.Upper);
        if (section === S.LEFT_TORSO) {
          expect(upper.lo[0]).toBeGreaterThan(-4.316);
          expect(upper.lo[0]).toBeLessThan(-3.8);
          expect(upper.hi[1]).toBeCloseTo(25.707, 2);
        } else {
          expect(upper.hi[1]).toBeLessThan(10);
          expect(upper.lo[2]).toBeGreaterThan(25);
          expect(upper.lo[0]).toBeCloseTo(-35.48, 1);
        }
      }
    }
  },
  120000,
);

itWithModels(
  'aligns the Excalibur pulse emitter with the outstretched sleeve and keeps it attached when just the hand is lost',
  async () => {
    const { record } = await result();
    const p = await print();
    for (const lv of [MountLevel.Studio, MountLevel.Board]) {
      const { table, stockPlacements } = record.levels[lv];
      const id = stockPlacements.find(
        (s) => s.style === 'pulse.s1',
      )!.hardpointId;
      const laser = table.hardpoints.find((s) => s.id === id)!;
      expect(laser.section).toBe(S.LEFT_FOREARM);
      expect(laser.barrelFit?.estimated).toBe(true);
      const {
        forward: [x, y, z],
        scale,
      } = laser.anchor.rest;
      expect((Math.atan2(x, y) * 180) / Math.PI).toBeCloseTo(-67.6, 0);
      expect(Math.abs(z)).toBeLessThan(0.005);
      const [lx, ly, lz] = applyFrame(laser.anchor.rest, [
        0,
        laser.barrelFit!.front,
        0,
      ]);
      const [cx, cy, cz] = seatContact(laser);
      expect(Math.hypot(cx + 31.54, cy - 5.91, cz - 34.54)).toBeLessThan(0.12);
      expect(Math.hypot(lx + 35.606, ly - 7.583, lz - 34.537)).toBeLessThan(
        0.05,
      );
      expect(laser.barrelFit!.width * scale).toBeCloseTo(1.407, 1);
      expect((laser.barrelFit!.front - HEEL_INSET) * scale).toBeCloseTo(4.4, 1);
      const sizing = { tonnage: record.tonnage, chassisId: table.chassisId };
      // The outstretched sleeve has no blade beside it.
      expect(
        printedPartCheck(
          table.chassisId,
          p[lv].strip.surfaces,
        )([
          {
            id: `${laser.id}[0]`,
            tree: meshTree(
              seatHardware(laser, ['pulse.s1'], lv, sizing).weapons.flat(),
            ),
          },
        ]),
      ).toEqual([]);
      for (const section of [S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND]) {
        const omitted = sectionSubtree(section, p.geometry.configuration);
        const lost = segmentBodySurfaces(
          p[lv].strip.surfaces,
          omitted,
          table.sectionCuts,
        ).surfaces;
        const mesh = stripMesh(lost, G.Upper);
        expect(mesh.shells.length).toBe(1);
        const left = groupBounds(lost, G.Upper).lo[0];
        if (section === S.LEFT_UPPER_ARM) expect(left).toBeCloseTo(-16, 0);
        if (section === S.LEFT_FOREARM) expect(left).toBeCloseTo(-21.29, 1);
        if (section === S.LEFT_HAND) {
          // The lip below the new contact belongs to the forearm housing.
          expect(left).toBeCloseTo(-31.9665, 2);
          const gear = seatHardware(laser, ['pulse.s1'], lv, sizing);
          expect(
            crosses(
              meshTree([...gear.supports, ...gear.weapons.flat()]),
              shellTree(mesh, 0),
            ),
          ).toBe(true);
          // No fragment of the fist can survive below the retained sleeve.
          expect(
            mesh.indices.some(
              (v) =>
                mesh.positions[v * 3] < -31.2 &&
                mesh.positions[v * 3 + 2] < 33.75,
            ),
          ).toBe(false);
        }
      }
    }
  },
  120000,
);

itWithModels(
  'holds guns off the drill and cutter printed on the Dig Lord',
  () => {
    const {
      jobs: [job],
      directory,
    } = readGalleryJobs(['dig-lord-rcl-4-miningmech']);
    /** A small closed solid around one point of the print. */
    const at = ([x, y, z]: readonly number[]) => {
      const r = 0.2;
      return meshTree([
        {
          positions: new Float32Array(
            [
              [x + r, y + r, z + r],
              [x - r, y - r, z + r],
              [x - r, y + r, z - r],
              [x + r, y - r, z - r],
            ].flat(),
          ),
          indices: new Uint32Array([0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2]),
        },
      ]);
    };
    for (const lv of [MountLevel.Studio, MountLevel.Board]) {
      const body = readGalleryLevel(job.asset, lv, directory);
      const { positions, indices } = stripMesh(body, G.Upper);
      const point = (v: number) => [...positions.subarray(3 * v, 3 * v + 3)];
      const farthest = (reach: (x: number, y: number) => number) =>
        point(
          indices.reduce((best, v) =>
            reach(positions[3 * v], positions[3 * v + 1]) >
            reach(positions[3 * best], positions[3 * best + 1])
              ? v
              : best,
          ),
        );
      const check = printedPartCheck(job.asset.id, body);
      const found = (tip: readonly number[]) =>
        check([{ id: 'gun', tree: at(tip) }]);
      // The end of each tool, out along its splayed shaft.
      for (const [side, key] of [
        [-1, 'printed-drill'],
        [1, 'printed-cutter'],
      ] as const) {
        const tip = farthest((x, y) =>
          side * x > 0 ? side * x * 0.5 + y * Math.sqrt(0.75) : -Infinity,
        );
        expect(found(tip)).toEqual([`collision:gun/${key}`]);
      }
      // The back of the casting is no tool.
      expect(found(farthest((_, y) => -y))).toEqual([]);
    }
  },
  120000,
);

itWithModels(
  'rejects a different arm bearing, rear weapon, or missing tower on the welded Excalibur',
  async () => {
    const { record } = await result();
    const { board, stock, stockId, geometry } = await print();
    const loadout = stock.find((s) => s.id === stockId)!.roster.loadout;
    const cuts = galleryCutPlan(board.strip.surfaces, geometry).refined;
    const reference = record.levels.studio.table.hardpoints;
    const fit = (prior = reference, roster = loadout, body = board.original) =>
      fitBladeArm(
        board.strip.surfaces,
        cuts,
        board.paired,
        geometry.configuration,
        roster,
        prior,
        body,
      )?.cuts;
    expect(fit()).toHaveLength(cuts.length);
    const shifted = (section: S) =>
      reference.map((s) =>
        s.section !== section
          ? s
          : {
              ...s,
              anchor: {
                ...s.anchor,
                rest: {
                  ...s.anchor.rest,
                  forward: [0, 1, 0] as const,
                  up: [0, 0, 1] as const,
                },
              },
            },
      );
    expect(fit(shifted(S.RIGHT_FOREARM))).toBeUndefined();
    // Failure to corroborate the optional outstretched sleeve leaves
    // its hand untouched, preserving the independent blade-side fit.
    const rejected = fit(shifted(S.LEFT_FOREARM));
    expect(rejected?.find((c) => c.section === S.LEFT_HAND)).toEqual(
      cuts.find((c) => c.section === S.LEFT_HAND),
    );
    expect(
      rejected?.find((c) => c.section === S.RIGHT_FOREARM)?.plane.normal,
    ).toEqual([0, 0, -1]);
    expect(
      fit(
        reference,
        loadout.map((w) =>
          w.equipmentId === 'gauss-rifle' ? { ...w, isRearMounted: true } : w,
        ),
      ),
    ).toBeUndefined();
    const withoutTower = segmentBodySurfaces(
      board.original,
      [S.LEFT_TORSO],
      record.levels.board.table.sectionCuts,
    ).surfaces;
    expect(fit(reference, loadout, withoutTower)).toBeUndefined();
  },
  120000,
);

itWithModels(
  'rejects two independently trimmable Excalibur poses when only one was shifted',
  async () => {
    const { board, stock, stockId, geometry } = await print();
    const loadout = stock.find((s) => s.id === stockId)!.roster.loadout;
    const original = stripGalleryWeapons(board.original, geometry, loadout);
    const shifted = {
      ...original,
      surfaces: original.surfaces.map((surface) => ({
        ...surface,
        positions: surface.positions.map((x, i) =>
          i % 3 === 2 ? x + 0.18 : x,
        ),
      })),
    };
    expect(
      pairedBladePrint({ high: shifted, low: shifted }, geometry, loadout)?.low
        .removals,
    ).toHaveLength(2);
    expect(
      pairedBladePrint({ high: original, low: shifted }, geometry, loadout),
    ).toBeUndefined();
  },
  120000,
);
