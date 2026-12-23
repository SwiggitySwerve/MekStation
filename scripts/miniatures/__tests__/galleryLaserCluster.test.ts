/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  frameErrors,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedBarrel } from '../gallery/barrels';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { createClearanceCheck } from '../gallery/verifyClearance';
import list from '../mounts/missingStockGuns.json';
import { readMissingList } from '../weaponSizeCheck';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const referenceId = 'shootist-st-8a';
const print = galleryPrintFixture(referenceId);
const inserts = [
  [L.CENTER_TORSO, [0, 5.79038, 31.60345]],
  [L.RIGHT_ARM, [16.25043, 14.18183, 27.81286]],
  [L.RIGHT_TORSO, [3.93187, 8.40539, 36.83348]],
] as const;

itWithModels(
  'uses the Shootist Gauss bore above the center of its stepped shroud and measures the tube instead of the heel',
  async () => {
    const { board, studio } = await print();
    const high = studio.strip.removals.find((r) => r.location === L.LEFT_ARM)!;
    const low = board.strip.removals.find((r) => r.location === L.LEFT_ARM)!;
    expect(high.axis).toBeDefined();
    expect(low.axis).toBeUndefined();
    expect(low.supportAxis).toBeDefined();
    expect(pairedBarrel(high, low)).toBeUndefined();
    const axis = pairedBarrel(low, high)!;
    expect(frameErrors(axis.frame)).toEqual([]);
    expect(axis.width).toBeCloseTo(2.43697, 3);
    expect(axis.height).toBeCloseTo(2.11049, 3);
    expect(axis.reach).toBeCloseTo(15.89219, 3);
    expect(axis.frame.origin[2]).toBeCloseTo(33.99466, 3);
    const root = applyFrame(axis.frame, [0, -axis.reach, 0]);
    expect(root[1]).toBeCloseTo(high.center[1], 4);
    expect(root[2] - high.center[2]).toBeCloseTo(0.911, 3);
    for (const detail of [studio, board])
      expect(
        detail.paired.find((r) => r.location === L.LEFT_ARM)?.axis,
      ).toEqual(axis);
  },
  30000,
);

itWithModels(
  'keeps a shroud trim but rejects a damaged Gauss rim as axis evidence',
  async () => {
    const { asset, studio, geometry, stock } = await print();
    const left = stock
      .find((r) => r.id === asset.id)!
      .roster.loadout.filter((m) => m.location === L.LEFT_ARM);
    let changed = 0;
    const chipped = studio.original.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        if (
          Math.abs(positions[i + 1] - 27.21549) < 0.0001 &&
          positions[i] < -14
        ) {
          positions[i] -= 0.2;
          changed++;
        }
      return { ...s, positions };
    });
    expect(changed).toBeGreaterThan(5);
    const { removals } = stripGalleryWeapons(chipped, geometry, left);
    expect(removals).toHaveLength(1);
    expect(removals[0].kind).toBe('trim');
    expect(removals[0].axis).toBeUndefined();
    expect(removals[0].supportAxis).toBeUndefined();
  },
  30000,
);

itWithModels(
  'finds all three Shootist laser apertures without removing a finger or the left gun mount',
  async () => {
    const { asset, board, studio, geometry, score, stock } = await print();
    expect(asset.id).toBe('shootist-st-9c');
    expect(score).toMatchObject({ paired: 4, requested: 4, issues: 0 });
    const left = stock
      .find((r) => r.id === asset.id)!
      .roster.loadout.filter((m) => m.location === L.LEFT_ARM);
    for (const level of [studio, board]) {
      const bare = stripGalleryWeapons(level.original, geometry, left);
      const mesh = stripMesh(bare.surfaces, G.Upper);
      const edits = new StripEdits(mesh);
      for (const [location, origin] of inserts) {
        const shell = mesh.shells.filter(
          ({ lo, hi }) =>
            Math.abs(hi[1] - origin[1]) < 0.1 &&
            [0, 2].every((i) => lo[i] < origin[i] && hi[i] > origin[i]),
        );
        expect(shell).toHaveLength(1);
        expect(edits.remove(shell[0].triangles)).toBe(true);
        const raw = level.strip.removals.find((r) => r.location === location)!;
        expect(raw.removedTriangles).toBe(shell[0].triangles.length);
        expect(raw.axis).toBeDefined();
        const { axis } = level.paired.find((r) => r.location === location)!;
        expect(frameErrors(axis!.frame)).toEqual([]);
        for (const [i, value] of origin.entries())
          expect(axis!.frame.origin[i]).toBeCloseTo(value, 3);
        expect(axis!.width).toBeCloseTo(1.494, 2);
        expect(axis!.height).toBeCloseTo(1.494, 2);
        expect(axis!.reach).toBeCloseTo(0.28018, 3);
      }
      expect(surfaceDigest(level.strip.surfaces)).toBe(
        surfaceDigest(edits.apply(bare.surfaces)),
      );
    }
  },
  30000,
);

itWithModels(
  'keeps the inboard housing attached when a front partner is missing, reversed, a pulse laser or physically absent',
  async () => {
    const { board, geometry, stock, asset } = await print();
    const { loadout } = stock.find((r) => r.id === asset.id)!.roster;
    const pulse = stock
      .find((r) => r.id === 'shootist-st-8a')!
      .roster.loadout.find((m) => m.location === L.RIGHT_ARM)!;
    const wrist = loadout.find((m) => m.location === L.RIGHT_ARM)!;
    const mesh = stripMesh(board.original, G.Upper);
    const insert = mesh.shells.find(
      ({ lo, hi }) =>
        lo[0] > 15 && hi[0] < 17.1 && Math.abs(hi[1] - 14.15) < 0.1,
    )!;
    const edits = new StripEdits(mesh);
    expect(edits.remove(insert.triangles)).toBe(true);
    for (const [source, changed] of [
      [board.original, loadout.filter((m) => m !== wrist)],
      [
        board.original,
        loadout.map((m) => (m === wrist ? { ...m, isRearMounted: true } : m)),
      ],
      [board.original, loadout.map((m) => (m === wrist ? pulse : m))],
      [edits.apply(board.original), loadout],
    ] as const) {
      const stripped = stripGalleryWeapons(source, geometry, changed);
      expect(stripped.removals.some((r) => r.location === L.RIGHT_TORSO)).toBe(
        false,
      );
      expect(
        stripped.removals.some(
          (r) => r.location === L.RIGHT_ARM && r.center[1] > 15,
        ),
      ).toBe(false);
    }
  },
  30000,
);

itWithModels(
  'keeps the Shootist wrist clear for custom barrels and all stock variants at both detail levels',
  async () => {
    const selected = await print();
    const { asset, geometry, stock, stockId } = selected;
    const {
      jobs: [job],
    } = readGalleryJobs([referenceId]);
    let reference;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { record, stockIssues, surfaces, customPlacements } =
        await measureLevel(
          {
            body: job.body,
            asset,
            geometry,
            stockId,
            loadouts: stock.map((s) => s.roster.loadout),
            views: false,
          },
          level,
          selected[level],
          reference,
        );
      expect(record.registrationIssues).toEqual([]);
      expect(record.sectionIssues).toEqual([]);
      // At table size the custom PPC and flamer are blocked on both meshes.
      const blocked = ['blocked:rt-front[0]', 'blocked:ra-front[0]'];
      expect(record.probeIssues).toEqual(blocked);
      expect(record.customIssues).toEqual(blocked);
      // Stock lasers are blocked on the board mesh only, as listed.
      const listed = readMissingList(list).filter(
        (gap) => gap.body === asset.id,
      );
      const seatOf: Record<string, string> = {
        [L.RIGHT_ARM]: 'ra-front',
        [L.RIGHT_TORSO]: 'rt-front',
      };
      expect(stockIssues.map((issues) => [...issues].sort())).toEqual(
        stock.map(({ id }) =>
          level === MountLevel.Board
            ? listed
                .filter((gap) => gap.variant === id)
                .map((gap) => gap.kind + ':' + seatOf[gap.location] + '[0]')
                .sort()
            : [],
        ),
      );
      const wrist = record.table.hardpoints.find((s) => s.id === 'ra-front')!;
      expect(wrist.barrelFit?.front).toBeCloseTo(0.76889, 3);
      expect(wrist.barrelFit).not.toHaveProperty('rim');
      expect(wrist.barrelFit?.estimated).toBeUndefined();
      expect(
        customPlacements.filter((p) => p.hardpointId === wrist.id),
      ).toMatchObject([{ style: 'flamer.s1' }]);
      // The mech's tonnage sets every gun's size.
      const sizing = { tonnage: job.body.tonnage };
      const { inspect } = createClearanceCheck(surfaces, level, sizing);
      const styles = ['flamer.s1'] as const;
      const flamer = inspect({ seat: wrist, styles });
      expect(flamer.supported).toBe(true);
      // It keeps the artist's muzzle, flush with the hand, so it is blocked.
      expect(flamer.issues).toEqual(['blocked:ra-front[0]']);
      // The pilot projects beyond the bell. Check both sides of the open
      // crown against the actual stripped wrist, independently of tip rays.
      const local = invertFrame(wrist.anchor.rest);
      const gun = stripMesh(transformByFrame(flamer.mesh, local), G.Upper);
      const hand = stripMesh(transformByFrame(surfaces, local), G.Upper);
      const fit = wrist.barrelFit!;
      // Table width and height, the artist's muzzle plane.
      const { lo, hi } = groupBounds(
        transformByFrame(flamer.mesh, local),
        G.Upper,
      );
      const table = gunExtents('flamer.s1', level, sizing);
      const { scale } = wrist.anchor.rest;
      expect(hi[0] - lo[0]).toBeCloseTo(table.width / scale, 4);
      expect(hi[2] - lo[2]).toBeCloseTo(table.height / scale, 4);
      expect(hi[1]).toBeCloseTo(fit.front, 4);
      // The pilot tip is the muzzle. The band which floors the open crown
      // and the crown's lip stand behind it in the module's proportions.
      const center = frontFace(gun, undefined, 0, 0, 1).depth;
      expect(center).toBeCloseTo((fit.front * 4.94) / 5.943, 3);
      const radius = 0.36 * (hi[0] - lo[0]);
      for (const x of [-radius, radius]) {
        const lip = frontFace(gun, undefined, x, 0, 1).depth;
        expect(lip - center).toBeCloseTo((fit.front * 0.62) / 5.943, 3);
        expect(lip).toBeGreaterThan(frontFace(hand, undefined, x, 0, 1).depth);
      }
      // The same gun at its full table length reaches clear of the wrist,
      // so the check above is about the flush muzzle.
      const stretched = {
        ...wrist,
        barrelFit: { ...fit, estimated: true as const },
      };
      expect(inspect({ seat: stretched, styles }).issues).toEqual([]);
      reference = record.table.hardpoints;
    }
  },
  30000,
);
