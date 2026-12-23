/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MODULE_STYLES } from '@/components/gameplay/miniatureAssets/weapons/styles';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { selectsExactly } from '../gallery/cutsShell';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { prepareBody } from '../gallery/prepare';
import { stripMesh } from '../gallery/stripMesh';
import { fragmentTree } from '../gallery/stripShellGeometry';
import { createClearanceCheck } from '../gallery/verifyClearance';
import { clearWrist } from '../gallery/wristClearance';
import { crosses, meshTree } from '../mounts/checks';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { NO_WRIST_FIT, wristIssues } from './lightrayWrist.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../gallery/wristClearance', () => ({
  clearWrist: jest.fn(
    jest.requireActual('../gallery/wristClearance').clearWrist,
  ),
}));
const id = 'lightray-lgh-4y';
const print = galleryPrintFixture(id);
let measured: ReturnType<typeof prepareBody> | undefined;
function candidate() {
  if (measured) return measured;
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  return (measured = prepareBody(job, recipes, directory, false));
}

// Independent shell witnesses from the two converted prints. The
// right wrist has its own two-part gun housing under the forearm.
const palm = [25, 26, 27, 28, 29, 30, 31, 32, 33, 34];

/** The mech's tonnage sets every gun's size. */
function mechSize() {
  const {
    jobs: [job],
  } = readGalleryJobs([id]);
  return { tonnage: job.body.tonnage };
}

// Some of them also run their line of fire into the arm.
const BLOCKED: Record<MountLevel, readonly string[]> = {
  [MountLevel.Studio]: [
    'missile.atm.s2.r12',
    'missile.mrm.s3.r30',
    'missile.mrm.s3.r40',
  ],
  [MountLevel.Board]: ['missile.mrm.s3.r40'],
};
itWithModels(
  'keeps Lightray replacement nozzles clear of the palm without shrinking stock guns',
  async () => {
    const { record, row } = await candidate();
    const selected = await print();
    const sizing = mechSize();
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 6,
      requested: 6,
      removals: true,
      sections: true,
      registration: true,
      geometry: false,
    });
    await expectListedGaps(record);
    expect(record.review).toEqual([]);
    expect(row.clear).toBe(
      record.variants.length - listedVariants(record).length,
    );
    for (const level of LEVELS) {
      // The launchers without a wrist fit are the only geometry issues.
      const fitted = record.levels[level];
      expect(fitted.customIssues).toEqual(wristIssues(level));
      expect([
        fitted.issues,
        fitted.probeIssues,
        fitted.sectionIssues,
        fitted.registrationIssues,
      ]).toEqual([[], [], [], []]);
      const mesh = stripMesh(selected[level].strip.surfaces, G.Upper);
      const hand = fragmentTree(
        mesh,
        palm.map((n) => mesh.shells[n]),
      );
      const carrier = fragmentTree(mesh, [mesh.shells[10], mesh.shells[13]]);
      const seat = record.levels[level].table.hardpoints.find(
        (s) => s.id === 'ra-front',
      )!;
      expect(seat.section).toBe(S.RIGHT_FOREARM);
      const fit = seat.barrelFit!;
      const styles = [
        'flamer.s1',
        'flamer.er.s1',
        'flamer.heavy.s2',
        'pulse.s3',
        'ppc.er.s2',
        'ppc.snub.s2',
      ] as const;
      for (const style of styles) {
        const [weapon] = seatHardware(seat, [style], level, sizing).weapons;
        const gun = meshTree(weapon);
        expect(crosses(carrier, gun)).toBe(true);
        expect(crosses(hand, gun)).toBe(false);
        // The table gives the thickness, the artist's print the muzzle.
        const { rest } = seat.anchor;
        const { lo, hi } = groupBounds(
          transformByFrame(weapon, invertFrame({ ...rest, scale: 1 })),
          seat.group,
        );
        const table = gunExtents(style, level, sizing);
        expect(hi[0] - lo[0]).toBeCloseTo(table.width, 4);
        expect(hi[2] - lo[2]).toBeCloseTo(table.height, 4);
        expect(hi[1]).toBeCloseTo(fit.front * rest.scale, 4);
      }
    }
  },
  180000,
);
itWithModels(
  'clears all single replacements against the actual Lightray hand and keeps the working fits and one gun on the wrist',
  async () => {
    const { record } = await candidate();
    const selected = await print();
    const sizing = mechSize();
    for (const level of LEVELS) {
      const body = selected[level].strip.surfaces;
      const mesh = stripMesh(body, G.Upper);
      const hand = fragmentTree(
        mesh,
        palm.map((n) => mesh.shells[n]),
      );
      const carrier = fragmentTree(mesh, [mesh.shells[10], mesh.shells[13]]);
      const seat = record.levels[level].table.hardpoints.find(
        (s) => s.id === 'ra-front',
      )!;
      const base = { ...seat, weaponLayouts: undefined };
      const checker = createClearanceCheck(body, level, sizing);
      const pairs = [
        ['flamer.s1', 'flamer.s1'],
        ['flamer.s1', 'laser.s2'],
        ['pulse.s3', 'flamer.s1'],
        ['ppc.er.s2', 'laser.s1'],
        ['missile.srm.s1.r6', 'flamer.s1'],
      ] as const;
      const changed: string[] = [];
      const unfit: string[] = [];
      // Full-size guns never share the wrist, with or without its layouts.
      for (const styles of pairs)
        for (const point of [seat, base])
          expect(() => seatHardware(point, styles, level, sizing)).toThrow(
            'One gun per connection point: ra-front',
          );
      for (const styles of MODULE_STYLES.map((s) => [s])) {
        const before = seatHardware(base, styles, level, sizing);
        const after = seatHardware(seat, styles, level, sizing);
        const original = [...before.supports, ...before.weapons.flat()];
        const current = [...after.supports, ...after.weapons.flat()];
        const gun = meshTree(current);
        expect({ styles, carrier: crosses(carrier, gun) }).toEqual({
          styles,
          carrier: true,
        });
        expect(checker.inspect({ seat, styles }).issues).toEqual(
          BLOCKED[level].includes(styles[0]) ? ['blocked:ra-front[0]'] : [],
        );
        if (crosses(hand, gun)) {
          // A gun that reaches the hand keeps its own place.
          expect(surfaceDigest(current)).toBe(surfaceDigest(original));
          unfit.push(styles[0]);
          continue;
        }
        if (!crosses(hand, meshTree(original)))
          expect(surfaceDigest(current)).toBe(surfaceDigest(original));
        else changed.push(styles[0]);
      }
      expect(unfit.sort()).toEqual([...NO_WRIST_FIT[level]].sort());
      expect(
        record.levels[level].warnings.filter((w) =>
          w.startsWith('wrist-clearance:'),
        ),
      ).toEqual(wristIssues(level));
      expect(changed).toContain('pulse.s3');
      expect(changed).toContain('artillery.arrow-iv.s3');
      expect(changed).toContain('flamer.fluid.s1');
      expect(seat.weaponLayouts?.map((l) => l.slots[0].style).sort()).toEqual(
        changed.sort(),
      );
    }
  },
  180000,
);
itWithModels(
  'reports the conflicting style when no shifted center reaches the original wrist plate',
  async () => {
    const { asset, geometry, stock, stockId, board } = await print();
    const {
      jobs: [{ body }],
    } = readGalleryJobs([id]);
    // Invalidate only the central backing witness. A side panel still
    // touches the mesh, which cannot establish a sound gun attachment.
    const actual = jest.requireActual<
      typeof import('../gallery/wristClearance')
    >('../gallery/wristClearance');
    jest
      .mocked(clearWrist)
      .mockImplementationOnce((seat, wrist) =>
        actual.clearWrist(seat, { ...wrist, plate: -1 }),
      );
    const { record } = await measureLevel(
      {
        asset,
        body,
        geometry,
        stockId,
        loadouts: stock.map((r) => r.roster.loadout),
        views: false,
      },
      MountLevel.Board,
      board,
    );
    const issue = 'wrist-clearance:ra-front@missile.lrm.s3.r20';
    expect(record.warnings).toContain(issue);
    expect(record.customIssues).toContain(issue);
    expect(
      record.table.hardpoints.find((s) => s.id === 'ra-front')!.weaponLayouts,
    ).toBeUndefined();
  },
  180000,
);
itWithModels(
  'drops all ten hand shells together even where the Lightray thumb bends in across the shoulder',
  async () => {
    const { record } = await candidate();
    const selected = await print();
    for (const level of LEVELS) {
      const { table, customLoadout } = record.levels[level];
      const bodySurfaces = selected[level].strip.surfaces;
      const mesh = stripMesh(bodySurfaces, G.Upper);
      const high = level === 'studio';
      const left = [
        ...(high ? [2, 3] : [6, 7]),
        17,
        18,
        19,
        20,
        21,
        22,
        23,
        24,
      ];
      const right = [...palm, 10, 13, high ? 5 : 9];
      const sections = [
        [S.RIGHT_HAND, palm],
        [S.RIGHT_FOREARM, right],
        [S.RIGHT_UPPER_ARM, [...right, high ? 4 : 8]],
        [S.LEFT_HAND, left],
        [S.LEFT_FOREARM, [...left, high ? 9 : 5]],
        [S.LEFT_UPPER_ARM, [...left, ...(high ? [1, 9] : [4, 5])]],
      ] as const;
      for (const [section, ids] of sections) {
        const cut = table.sectionCuts!.find((c) => c.section === section)!;
        expect(cut.mode).toBe(SectionCutMode.REMOVE_SHELLS);
        const group = ids.map((n) => mesh.shells[n]);
        expect(selectsExactly(bodySurfaces, mesh, cut, group)).toBe(true);
        const omittedSections = sectionSubtree(section, table.configuration);
        expect(
          segmentBodySurfaces(bodySurfaces, omittedSections, table.sectionCuts),
        ).toMatchObject({
          capTriangles: 0,
          removedTriangles: group.reduce((n, s) => n + s.triangles.length, 0),
        });
        const result = assembleCustomMount({
          ...mechSize(),
          assetId: id,
          level,
          table,
          bodySurfaces,
          loadout: customLoadout,
          omittedSections,
        });
        expect(
          result.placements.some((p) => p.hardpointId === 'ra-front'),
        ).toBe(!omittedSections.includes(S.RIGHT_FOREARM));
      }
    }
  },
  90000,
);
