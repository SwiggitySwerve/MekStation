/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  customMountSeats,
  seatHardware,
} from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import * as inputs from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { detailComparison } from '../gallery/registration';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import {
  shellTree,
  shellWitness,
  witnessedShell,
} from '../gallery/stripShellGeometry';
import { crosses, meshTree } from '../mounts/checks';
import { expectListedBuild } from './listedBuild.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 100;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../gallery/inputs', () => {
  const real = jest.requireActual<typeof inputs>('../gallery/inputs');
  return { ...real, readGalleryLevel: jest.fn(real.readGalleryLevel) };
});

async function jupiter() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = inputs.readGalleryJobs(['jupiter-unknown']);
  const rosters = new Map();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  return {
    job,
    pick: () => selectGalleryPrint(job, recipes, rosters, directory),
  };
}
itWithModels(
  'replaces both layered Jupiter racks and chest cannons, preserving the waist and both shoulder housings',
  async () => {
    const { job, pick } = await jupiter();
    const print = pick();
    expect(print.asset.id).toBe('jupiter-2');
    expect(print.score).toMatchObject({ paired: 6, requested: 6, issues: 0 });
    const input = {
      body: job.body,
      asset: print.asset,
      geometry: print.geometry,
      stockId: print.stockId,
      loadouts: print.stock.map(({ roster }) => roster.loadout),
      views: false,
    };
    const studio = await measureLevel(input, MountLevel.Studio, print.studio);
    const board = await measureLevel(
      input,
      MountLevel.Board,
      print.board,
      studio.record.table.hardpoints,
    );
    expect(
      detailComparison(
        studio.record.table.hardpoints,
        board.record.table.hardpoints,
      ).filter((row) => row.issue),
    ).toEqual([]);
    const interference: string[] = [];
    for (const [level, source, fit] of [
      [MountLevel.Studio, print.studio, studio],
      [MountLevel.Board, print.board, board],
    ] as const) {
      const { original, strip, paired } = source;
      const { record } = fit;
      await expectListedBuild(
        print.asset.id,
        job.body.tonnage,
        print.stock.map((row) => row.id),
        fit,
      );
      expect(record).toMatchObject({
        issues: [],
        warnings: [],
        probeIssues: [],
        customIssues: [],
        sectionIssues: [],
        registrationIssues: [],
      });
      const body = strip.surfaces;
      const before = stripMesh(original, G.Upper),
        after = stripMesh(body, G.Upper);
      const cuts = record.table.sectionCuts!;
      for (const [sign, location, torso, arm] of [
        [-1, L.LEFT_TORSO, S.LEFT_TORSO, S.LEFT_UPPER_ARM],
        [1, L.RIGHT_TORSO, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM],
      ] as const) {
        const roots = paired.filter((r) => r.location === location);
        const gun = roots.find((r) => r.axis)!;
        const pod = roots.find((r) => r.openings)!;
        expect(roots).toHaveLength(2);
        expect(gun.axis!.reach).toBeGreaterThan(10);
        expect(gun.center[2]).toBeGreaterThan(38);
        expect(pod.face!.wells).toHaveLength(15);
        expect(pod.capTriangles).toBeGreaterThan(0);
        const seat = customMountSeats(record.table).find(
          (s) => s.location === location && s.podFace,
        )!;
        expect(seat.podFace?.profile?.wells).toHaveLength(15);
        // The original tab crosses the top edge of the casting. A clear
        // center ray can still leave both central sleeves inside the tab.
        const tabs = before.shells.filter(
          (s) =>
            s.lo[0] < sign * 14 &&
            s.hi[0] > sign * 14 &&
            s.lo[2] > 46 &&
            s.lo[1] > 5,
        );
        expect(tabs).toHaveLength(1);
        const retained = witnessedShell(after, shellWitness(tabs[0]))!;
        expect(retained).toBeDefined();
        const tab = shellTree(after, retained.id);
        for (const [style, count] of [
          ['missile.lrm.s2.r15', 15],
          ['missile.lrm.s3.r20', 20],
          ['missile.lrm.s2.r10', 10],
          ['missile.srm.s1.r6', 6],
          [undefined, 0],
        ] as const) {
          const { weapons, supports } = seatHardware(
            seat,
            style ? [style] : [],
            level,
            SIZING,
          );
          const parts = [...supports, ...weapons.flat()];
          const sleeves = stripMesh(
            parts.filter((p) => p.material === M.Weapon),
            G.Upper,
          );
          expect(sleeves.shells).toHaveLength(count);
          const key = [level, location, count].join('/');
          for (const shell of sleeves.shells)
            if (crosses(tab, shellTree(sleeves, shell.id)))
              interference.push(key + '/tube-' + shell.id);
          const backing = parts.filter((p) => p.material !== M.Weapon);
          if (!crosses(tab, meshTree(backing)))
            interference.push(key + '/unsupported-tab');
        }
        const depth = (mesh: typeof before, x: number, z: number) =>
          frontFace(mesh, undefined, sign * x, z, 1).depth;
        // Sample the physical print independently of the chosen anchors.
        expect(depth(after, 4.65, 30.3)).toBe(depth(before, 4.65, 30.3));
        expect(depth(before, 7.08, 38.12)).toBeGreaterThan(23);
        expect(depth(after, 7.08, 38.12)).toBeLessThan(14);
        const damaged = (id: S) =>
          stripMesh(
            segmentBodySurfaces(body, sectionSubtree(id, C.BIPED), cuts)
              .surfaces,
            G.Upper,
          );
        const withoutArm = damaged(arm),
          withoutSide = damaged(torso);
        for (const x of [11.5, 14, 17]) {
          expect(depth(after, x, 43)).toBeGreaterThan(5);
          expect(depth(withoutArm, x, 43)).toBeCloseTo(depth(after, x, 43), 5);
          expect(depth(withoutSide, x, 43)).toBe(-Infinity);
        }
        expect(depth(withoutSide, 7.08, 38.12)).toBe(-Infinity);
      }
    }
    expect(interference).toEqual([]);
  },
  120000,
);
itWithModels(
  'refuses a shifted board bank instead of copying a studio-only solution',
  async () => {
    const { pick } = await jupiter();
    const read =
      jest.requireActual<typeof inputs>('../gallery/inputs').readGalleryLevel;
    let check: (() => void) | undefined;
    const spy = jest
      .mocked(inputs.readGalleryLevel)
      .mockImplementation((asset, level, dir) => {
        const original = read(asset, level, dir);
        if (level !== MountLevel.Board || asset.id !== 'jupiter-2')
          return original;
        const changed = original.map((s) => {
          if (s.group !== G.Upper) return s;
          const positions = s.positions.slice();
          for (let i = 0; i < positions.length; i += 3)
            if (positions[i] < -9 && positions[i + 2] > 38) positions[i] -= 1;
          return { ...s, positions };
        });
        const digest = surfaceDigest(changed);
        check = () => expect(surfaceDigest(changed)).toBe(digest);
        return changed;
      });
    try {
      const print = pick();
      expect(print.asset.id).toBe('jupiter-2');
      expect(print.score.paired).toBeLessThan(print.score.requested);
      for (const { strip } of [print.studio, print.board]) {
        expect(strip.warnings).toContain('strip-launcher:Left Torso:front:0/1');
        expect(strip.removals.some((r) => r.openings)).toBe(false);
      }
      expect(check).toBeDefined();
      check!();
    } finally {
      spy.mockImplementation(read);
    }
  },
  90000,
);
