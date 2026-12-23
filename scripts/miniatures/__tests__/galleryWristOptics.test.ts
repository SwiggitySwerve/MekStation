/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { matchesBarrel } from '../gallery/barrels';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { pairPrint } from '../gallery/pairedPrint';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { expectListedBuild } from './listedBuild.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 80;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function choose() {
  const id = 'hatamoto-godai-htm-30z';
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const source = await readGalleryRoster(id, C.BIPED);
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[id, source]]),
    directory,
  );
  return { print, source, job };
}
let selected: ReturnType<typeof choose> | undefined;
const assembly = () => (selected ??= choose());

itWithModels(
  'aims both Godai wrist lasers under the fist and keeps the 15-tube left launcher',
  async () => {
    const { print, source, job } = await assembly();
    const { asset, geometry, stockId } = print;
    expect(print.score).toMatchObject({
      identified: true,
      requested: 4,
      paired: 4,
    });
    for (const level of [MountLevel.Studio, MountLevel.Board] as const) {
      const data = print[level];
      const { strip, paired } = data;
      const arms = paired
        .filter((r) => r.location === L.RIGHT_ARM)
        .sort((a, b) => a.center[0] - b.center[0]);
      expect(arms).toHaveLength(2);
      expect(
        paired.find((r) => r.location === L.LEFT_ARM)?.face?.wells,
      ).toHaveLength(15);
      expect(strip.warnings).toEqual([]);
      for (const [i, r] of arms.entries()) {
        expect(r.kind).toBe('trim');
        expect(r.capTriangles).toBeGreaterThan(0);
        const axis = r.axis!;
        expect(axis.frame.origin[0]).toBeCloseTo([9.325, 11.921][i], 2);
        expect(axis.frame.origin[2]).toBeCloseTo([24.117, 24.719][i], 2);
        expect(axis.frame.forward[0]).toBeCloseTo(-0.132, 2);
        expect(axis.frame.up[0]).toBeCloseTo(-0.22, 2);
        expect(axis.width).toBeCloseTo(1.432, 2);
        expect(axis.reach).toBeCloseTo(1.064, 2);
      }
      if (level === MountLevel.Studio) continue;
      const input = {
        asset,
        body: job.body,
        geometry,
        stockId,
        loadouts: [source.loadout],
        views: false,
      };
      const { record, stockIssues, stockBacks } = await measureLevel(
        input,
        level,
        data,
      );
      await expectListedBuild(asset.id, TONNAGE, [stockId], {
        record,
        stockIssues,
        stockBacks,
      });
      expect(record.sectionIssues).toEqual([]);
      expect(record.registrationIssues).toEqual([]);
      const seats = record.table.hardpoints.filter(
        (s) => s.location === L.RIGHT_ARM,
      );
      expect(seats).toHaveLength(2);
      for (const root of arms)
        expect(
          seats.filter(
            (s) =>
              s.section === S.RIGHT_FOREARM && matchesBarrel(s, root.axis!),
          ),
        ).toHaveLength(1);
      const count = (loss?: S, removed = 0) => {
        let drop = removed;
        const loadout = source.loadout.filter(
          (w) => w.location !== L.RIGHT_ARM || drop-- <= 0,
        );
        const result = assembleCustomMount({
          tonnage: TONNAGE,
          assetId: asset.id,
          level,
          bodySurfaces: strip.surfaces,
          table: record.table,
          loadout,
          omittedSections: loss ? sectionSubtree(loss, C.BIPED) : [],
        });
        return result.placements.filter((p) =>
          seats.some((s) => s.id === p.hardpointId),
        ).length;
      };
      expect(count()).toBe(2);
      expect(count(undefined, 1)).toBe(1);
      expect(count(undefined, 2)).toBe(0);
      expect(count(S.RIGHT_HAND)).toBe(2);
      expect(count(S.RIGHT_FOREARM)).toBe(0);
      expect(count(S.RIGHT_TORSO)).toBe(0);
    }
  },
  90000,
);

itWithModels(
  'uses the Godai chest lens under the shield instead of the flagpole for laser AMS',
  async () => {
    const { print, source, job } = await assembly();
    const { asset, geometry, stockId } = print;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const data = print[level];
      const optic = data.paired.find((r) => r.location === L.RIGHT_TORSO);
      expect(optic?.axis).toBeDefined();
      const { frame, width, reach } = optic!.axis!;
      expect(frame.forward[0]).toBeCloseTo(0, 3);
      expect(frame.forward[1]).toBeCloseTo(Math.sqrt(3) / 2, 3);
      expect(frame.forward[2]).toBeCloseTo(0.5, 3);
      expect(frame.origin[0]).toBeCloseTo(4.387, 2);
      expect(frame.origin[1]).toBeCloseTo(5.88, 1);
      expect(frame.origin[2]).toBeCloseTo(35.19, 1);
      expect(width).toBeCloseTo(2.328, 2);
      expect(reach).toBeCloseTo(1.77, 1);
      const { record, stockIssues, stockBacks } = await measureLevel(
        {
          asset,
          body: job.body,
          geometry,
          stockId,
          loadouts: [source.loadout],
          views: false,
        },
        level,
        data,
      );
      await expectListedBuild(asset.id, TONNAGE, [stockId], {
        record,
        stockIssues,
        stockBacks,
      });
      expect(record.sectionIssues).toEqual([]);
      expect(record.registrationIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      const seat = record.table.hardpoints.find(
        (s) =>
          s.location === L.RIGHT_TORSO &&
          s.section === S.RIGHT_TORSO &&
          matchesBarrel(s, optic!.axis!),
      );
      expect(seat).toBeDefined();
      expect(
        record.stockPlacements
          .filter((p) => p.hardpointId === seat!.id)
          .map((p) => p.style),
      ).toEqual(['laser.ams.s1']);
    }
  },
  120000,
);

itWithModels(
  'does not sacrifice a chest bracket when the coarse Godai optic is missing',
  async () => {
    const { print, source } = await assembly();
    const { studio, board, geometry } = print;
    const mesh = stripMesh(board.original, G.Upper);
    const lenses = mesh.shells.filter(
      (s) =>
        s.lo[0] > 3.5 &&
        s.hi[0] < 5.3 &&
        s.lo[1] > 4 &&
        s.hi[1] > 5.8 &&
        s.lo[2] > 33.8 &&
        s.hi[2] < 35.65,
    );
    expect(lenses).toHaveLength(1);
    const drop = new StripEdits(mesh);
    expect(drop.remove(lenses[0].triangles)).toBe(true);
    const status = rosterStatus(source, false);
    const changed = pairPrint({
      studio: studio.original,
      board: drop.apply(board.original),
      geometry,
      identified: true,
      roster: source,
      status,
      variants: [status.weapons],
    });
    for (const data of [changed.studio, changed.board]) {
      expect(data.paired.some((r) => r.location === L.RIGHT_TORSO)).toBe(false);
      expect(data.strip.warnings).toContain(
        'strip-unresolved:Right Torso:front:0/1',
      );
      expect(data.paired).toHaveLength(3);
    }
  },
  90000,
);

itWithModels(
  'keeps the Godai wrist intact if the second laser is missing on board',
  async () => {
    const { print, source } = await assembly();
    const { studio, board, geometry } = print;
    const mesh = stripMesh(board.original, G.Upper);
    const rails = mesh.shells.filter(
      (s) =>
        s.lo[0] > 7 &&
        s.lo[1] > 0 &&
        s.lo[2] < 25 &&
        s.hi[1] > 7 &&
        s.hi[1] < 9,
    );
    expect(rails).toHaveLength(2);
    const drop = new StripEdits(mesh);
    expect(drop.remove(rails[0].triangles)).toBe(true);
    const status = rosterStatus(source, false);
    const changed = pairPrint({
      studio: studio.original,
      board: drop.apply(board.original),
      geometry,
      identified: true,
      roster: source,
      status,
      variants: [status.weapons],
    });
    for (const data of [changed.studio, changed.board]) {
      expect(data.paired.some((r) => r.location === L.RIGHT_ARM)).toBe(false);
      expect(data.strip.warnings).toContain(
        'strip-unresolved:Right Arm:front:0/2',
      );
      expect(data.paired.some((r) => r.openings === 15)).toBe(true);
    }
  },
  90000,
);
