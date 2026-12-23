/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { matchesBarrel } from '../gallery/barrels';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const sides = [
  [S.LEFT_TORSO, S.LEFT_UPPER_ARM, -1],
  [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, 1],
] as const;

/** What one level finds: each variant's stock guns without a good place,
 * and the issues of the custom and probe builds. */
interface IFindings {
  readonly stock: Readonly<Record<string, readonly string[]>>;
  readonly arm: readonly string[];
}
type Found = Readonly<Record<MountLevel, IFindings>>;

const vikingStock = {
  'viking-vkg-2f': [
    'missing:mount:Left Leg:machine-gun:1',
    'missing:mount:Right Leg:machine-gun:1',
    'missing:mount:Left Torso:lrm-15:0',
    'missing:mount:Right Torso:lrm-15:0',
  ],
  'viking-vkg-3a': [
    'missing:mount:Left Torso:mml-7:0',
    'missing:mount:Right Torso:medium-pulse-laser:0',
  ],
  'viking-vkg-3w': ['missing:mount:Right Arm:mml-9:1'],
};
const vikingLeftArm = [
  'collision:la-front[0]/la-front-2[0]',
  'collision:la-front-2[0]/la-front-3[0]',
];
const viking: Found = {
  [MountLevel.Studio]: {
    stock: {
      ...vikingStock,
      'viking-vkg-2g': ['blocked:ra-front[0]', ...vikingLeftArm],
    },
    arm: ['blocked:ra-front[0]'],
  },
  [MountLevel.Board]: {
    stock: { ...vikingStock, 'viking-vkg-2g': vikingLeftArm },
    arm: [],
  },
};

const redShiftLevel: IFindings = {
  stock: {
    'red-shift-rds-2a': [],
    'red-shift-rds-2b': [],
    'red-shift-rds-3a': [
      'missing:mount:Left Arm:er-medium-laser:1',
      'missing:mount:Right Arm:er-medium-laser:1',
    ],
  },
  arm: [],
};
const redShift: Found = {
  [MountLevel.Studio]: redShiftLevel,
  [MountLevel.Board]: redShiftLevel,
};

async function* assemblies(id: string, model: string, found: Found) {
  const print = await galleryPrintFixture(id, C.BIPED, model)();
  const { asset, stockId, stock, geometry } = print;
  const { body } = readGalleryJobs([id]).jobs[0];
  const loadouts = stock.map(({ roster }) => roster.loadout);
  let previous: readonly ISeatHardpoint[] | undefined;
  for (const level of [MountLevel.Studio, MountLevel.Board]) {
    const source = print[level];
    const { surfaces, record, stockIssues } = await measureLevel(
      { asset, stockId, geometry, body, loadouts, views: false },
      level,
      source,
      previous,
    );
    expect(
      Object.fromEntries(stock.map((row, i) => [row.id, stockIssues[i]])),
    ).toEqual(found[level].stock);
    expect(record).toMatchObject({
      issues: [],
      sectionIssues: [],
      registrationIssues: [],
      customIssues: found[level].arm,
      probeIssues: found[level].arm,
      surfaceHash: surfaceDigest(source.strip.surfaces),
    });
    const { hardpoints, sectionCuts = [] } = record.table;
    previous = hardpoints;
    const damage = (...lost: S[]) => {
      const omitted = lost.flatMap((s) => sectionSubtree(s, C.BIPED));
      const selected = sectionCuts.filter((c) => omitted.includes(c.section));
      const after = segmentBodySurfaces(surfaces, omitted, selected).surfaces;
      expect(countOpenSeams(surfaces, after, selected)).toBe(0);
      return stripMesh(after, G.Upper);
    };
    yield {
      damage,
      bare: stripMesh(surfaces, G.Upper),
      hardpoints,
      paired: source.paired,
    };
  }
}

itWithModels(
  'takes Viking shoulder covers with the torso and keeps both complete aerials and the inboard bearings',
  async () => {
    for await (const { damage, bare } of assemblies(
      'viking-vkg-2f',
      'viking-vkg-2g',
      viking,
    )) {
      const masts = bare.shells.filter((s) => s.hi[2] > 51);
      expect(masts).toHaveLength(2);
      const both = damage(S.LEFT_TORSO, S.RIGHT_TORSO);
      for (const [section, arm, sign] of sides) {
        const flank = damage(section);
        // The top of the casting narrows to an upright lip outside the bearing.
        const [x, z] = sign < 0 ? [-7.8, 46.42] : [5.5, 47.72];
        const lip = (mesh: typeof bare) =>
          frontFace(mesh, undefined, x, z, 1).shell;
        expect(lip(bare)).toBeDefined();
        expect(lip(damage(arm))).toBeDefined();
        for (const mesh of [flank, both]) {
          expect(lip(mesh)).toBeUndefined();
          // The high rear corner survives a yaw-only trim as a thin
          // upright plate even if the front of the sleeve has cleared.
          if (sign > 0)
            expect(
              mesh.shells.some(
                (s) => s.lo[0] > 0 && s.hi[2] > 47.3 && s.hi[2] < 51,
              ),
            ).toBe(false);
          for (const mast of masts)
            expect(witnessedShell(mesh, shellWitness(mast))).toBeDefined();
          const bearing = frontFace(
            mesh,
            undefined,
            sign < 0 ? -5 : 2.6,
            z - 1,
            1,
          );
          expect(bearing.shell).toBeDefined();
          expect(bearing.depth).toBeCloseTo(
            frontFace(bare, undefined, sign < 0 ? -5 : 2.6, z - 1, 1).depth,
            4,
          );
        }
      }
    }
  },
  90000,
);

itWithModels(
  'centers custom Red Shift weapons on the grilles, loses each grille with its flank and retains the short cast muzzle depths',
  async () => {
    for await (const { damage, bare, hardpoints, paired } of assemblies(
      'red-shift-rds-2a',
      'red-shift-rds-2b',
      redShift,
    )) {
      expect(paired).toHaveLength(2);
      for (const root of paired) {
        expect(root.axis?.reach).toBeCloseTo(0.35235, 4);
        expect(
          hardpoints.some(
            (s) => s.location === root.location && matchesBarrel(s, root.axis!),
          ),
        ).toBe(true);
      }
      const both = damage(S.LEFT_TORSO, S.RIGHT_TORSO);
      const depth = (mesh: typeof bare, x: number) =>
        frontFace(mesh, undefined, x, 36, 1).depth;
      for (const [section, arm, sign] of sides) {
        const gun = hardpoints.find(
          (h) => h.section === section && h.anchor.rest.forward[1] > 0,
        )!;
        const [x, , z] = gun.anchor.rest.origin;
        expect(sign * x).toBeGreaterThan(3.5);
        expect(sign * x).toBeLessThan(5.5);
        expect(z).toBeGreaterThan(34);
        expect(z).toBeLessThan(37.5);
        const flank = damage(section);
        expect(depth(bare, 4 * sign)).toBeGreaterThan(4);
        expect(depth(damage(arm), 4 * sign)).toBeCloseTo(
          depth(bare, 4 * sign),
          4,
        );
        expect(depth(flank, -4 * sign)).toBeCloseTo(depth(bare, -4 * sign), 4);
        for (const mesh of [flank, both]) {
          expect(depth(mesh, 4 * sign)).toBeLessThan(2);
          expect(depth(mesh, 0)).toBeCloseTo(depth(bare, 0), 4);
        }
      }
    }
  },
  90000,
);
