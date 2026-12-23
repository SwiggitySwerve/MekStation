/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  omittedSectionsForLocations,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { pairPrint } from '../gallery/pairedPrint';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { splitArmCandidate } from '../gallery/splitArm';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedBuild } from './listedBuild.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 85;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function pick() {
  const id = 'lu-wei-bing-ln-4b';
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
let selected: ReturnType<typeof pick> | undefined;
const assembly = () => (selected ??= pick());

itWithModels(
  'recovers the split gun and both underslung Lu Wei Bing sleeves at their printed angles',
  async () => {
    const { print, source, job } = await assembly();
    const cannon = source.loadout.find((m) => m.splitSlots)!;
    expect(cannon.location).toBe(L.RIGHT_TORSO);
    expect(splitArmCandidate(source)).toBeUndefined();
    expect(print.score).toMatchObject({
      identified: false,
      paired: 4,
      requested: 4,
    });
    const { roster, status } = print.stock[0];
    expect(
      status.weapons.find((w) => w.instanceId === cannon.instanceId)?.location,
    ).toBe(L.RIGHT_TORSO);
    expect(
      roster.loadout.filter((m) => m.instanceId === cannon.instanceId),
    ).toEqual([
      {
        ...cannon,
        ...cannon.splitSlots,
        splitSlots: { location: L.RIGHT_TORSO, slots: cannon.slots },
      },
    ]);
    for (const { original, strip, paired } of [print.studio, print.board]) {
      expect(strip.warnings).toEqual([]);
      const launcher = paired.find((r) => r.location === L.LEFT_TORSO)!;
      expect(launcher).toMatchObject({ kind: 'wells', openings: 5 });
      expect(launcher.capTriangles).toBeGreaterThan(0);
      expect(launcher.face!.wells).toHaveLength(5);
      expect(launcher.face!.wells!.filter((w) => w.x < 0)).toHaveLength(2);
      expect(launcher.face!.frame.forward[2]).toBeCloseTo(0.187, 2);
      expect(launcher.face!.frame.forward[0]).toBeCloseTo(0.083, 2);
      expect(launcher.face!.width).toBeGreaterThan(2.85);
      expect(launcher.face!.width).toBeLessThan(3.25);
      expect(launcher.reach).toBeGreaterThan(0.1);
      expect(launcher.reach).toBeLessThan(0.3);
      expect(
        stripMesh(original, G.Upper).shells.length -
          stripMesh(strip.surfaces, G.Upper).shells.length,
      ).toBe(2);
      const gun = paired.find((r) => r.location === L.RIGHT_ARM)!;
      expect(gun.kind).toBe('trim');
      expect(gun.capTriangles).toBeGreaterThan(0);
      expect(gun.axis!.frame.forward[2]).toBeCloseTo(-0.673, 2);
      expect(gun.axis!.frame.forward[0]).toBeCloseTo(0.207, 2);
      expect(gun.axis!.frame.up[0]).toBeCloseTo(-0.129, 2);
      expect(gun.axis!.width).toBeCloseTo(3.13, 1);
      expect(gun.axis!.reach).toBeGreaterThan(9);
      expect(gun.axis!.reach).toBeLessThan(10);
      const pair = paired.filter((r) => r.location === L.LEFT_ARM);
      expect(pair).toHaveLength(2);
      for (const root of pair) {
        expect(root.kind).toBe('shell');
        expect(root.axis!.frame.forward[0]).toBeCloseTo(-0.103, 2);
        expect(root.axis!.frame.forward[2]).toBeCloseTo(-0.302, 2);
        expect(root.axis!.frame.up[0]).toBeCloseTo(0.061, 2);
        expect(root.axis!.reach).toBeCloseTo(1.01, 1);
        expect(root.axis!.width).toBeCloseTo(1.37, 1);
      }
    }
    const { geometry, stockId, asset, board } = print;
    const { record, stockIssues, stockBacks } = await measureLevel(
      {
        asset,
        body: job.body,
        geometry,
        stockId,
        loadouts: [roster.loadout],
        views: false,
      },
      MountLevel.Board,
      board,
    );
    await expectListedBuild(asset.id, TONNAGE, ['lu-wei-bing-ln-4b'], {
      record,
      stockIssues,
      stockBacks,
    });
    expect([
      ...record.probeIssues,
      ...record.sectionIssues,
      ...record.customIssues,
      ...record.registrationIssues,
    ]).toEqual([]);
    const cell = record.table.hardpoints.find(
      (s) => s.location === L.LEFT_TORSO && s.id.includes('-front'),
    )!;
    expect(cell.podFace?.profile?.wells).toHaveLength(5);
    expect(cell.anchor.rest.forward[2]).toBeCloseTo(0.187, 2);
    const ppcs = record.stockPlacements.filter(
      (p) => p.style === 'ppc.light.s1',
    );
    expect(new Set(ppcs.map((p) => p.hardpointId)).size).toBe(2);
    expect(ppcs.every((p) => p.section === S.LEFT_HAND)).toBe(true);
    for (const loss of [L.LEFT_TORSO, L.RIGHT_TORSO, L.LEFT_ARM, L.RIGHT_ARM]) {
      const omittedSections = omittedSectionsForLocations([loss], C.BIPED);
      const damaged = assembleCustomMount({
        tonnage: TONNAGE,
        bodySurfaces: board.strip.surfaces,
        level: MountLevel.Board,
        table: record.table,
        loadout: roster.loadout,
        assetId: asset.id,
        omittedSections,
      });
      expect(damaged.placements).toEqual(
        record.stockPlacements.filter(
          (p) => !omittedSections.includes(p.section),
        ),
      );
    }
  },
  90000,
);

itWithModels(
  'rejects a moved board muzzle, a different split and a false stock direction',
  async () => {
    const { print, source } = await assembly();
    expect(print.score.paired).toBe(4);
    const { studio, board, geometry } = print;
    const shifted = board.original.map((s) => ({
      ...s,
      positions: s.positions.map((v, i) =>
        s.group === G.Upper &&
        i % 3 === 2 &&
        s.positions[i - 1] > 21 &&
        s.positions[i - 2] > 0
          ? v - 1
          : v,
      ),
    }));
    const reversed = {
      ...source,
      loadout: source.loadout.map((m) =>
        m.location === L.LEFT_ARM ? { ...m, isRearMounted: true } : m,
      ),
    };
    const wrong = {
      ...source,
      loadout: source.loadout.map((m) =>
        m.splitSlots ? { ...m, equipmentId: 'uac-20', name: 'Ultra AC/20' } : m,
      ),
    };
    for (const [low, roster] of [
      [shifted, source],
      [board.original, reversed],
      [board.original, wrong],
    ] as const) {
      const status = rosterStatus(roster, false);
      const result = pairPrint({
        studio: studio.original,
        board: low,
        geometry,
        roster,
        status,
        identified: false,
        variants: [status.weapons],
      });
      expect(result.previewRoster).toBeUndefined();
      expect(result.studio.paired).toHaveLength(0);
      expect(result.board.paired).toHaveLength(0);
    }
  },
  90000,
);

itWithModels(
  'withholds both sloped plates if a single board well loses its original floor',
  async () => {
    const { print, source } = await assembly();
    const { studio, board, geometry } = print;
    let changed = 0;
    const filled = board.original.map((s) => ({
      ...s,
      positions: s.positions.map((v, i) => {
        if (
          s.group === G.Upper &&
          i % 3 === 1 &&
          v > 5.35 &&
          v < 5.9 &&
          Math.hypot(s.positions[i - 1] + 7.96, s.positions[i + 1] - 38.04) <
            0.59
        ) {
          changed++;
          return v + 0.5;
        }
        return v;
      }),
    }));
    expect(changed).toBeGreaterThan(0);
    const status = rosterStatus(source, false);
    const result = pairPrint({
      studio: studio.original,
      board: filled,
      geometry,
      roster: source,
      status,
      identified: false,
      variants: [status.weapons],
    });
    for (const level of [result.studio, result.board]) {
      expect(level.strip.warnings).toContain(
        'strip-launcher:Left Torso:front:0/1',
      );
      expect(level.paired.map((r) => r.location).sort()).toEqual([
        L.LEFT_ARM,
        L.LEFT_ARM,
        L.RIGHT_ARM,
      ]);
    }
  },
  90000,
);
