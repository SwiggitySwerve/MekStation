/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitBlankShoulders } from '../gallery/blankShoulders';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'declines a broken door or a rear-facing request on either shoulder',
  async () => {
    const id = 'mad-cat-prime';
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const roster = await readGalleryRoster(id, C.BIPED);
    const { loadout } = roster;
    const print = selectGalleryPrint(
      job,
      recipes,
      new Map([[id, roster]]),
      directory,
    );
    const body = print.studio.original;
    const { refined } = galleryCutPlan(body, print.geometry);
    expect(
      fitBlankShoulders(body, refined, [], C.BIPED, loadout),
    ).toBeDefined();
    for (const [sign, location] of [
      [-1, L.LEFT_TORSO],
      [1, L.RIGHT_TORSO],
    ] as const) {
      const flipped = loadout.map((m) =>
        m.location === location ? { ...m, isRearMounted: true } : m,
      );
      expect(
        fitBlankShoulders(body, refined, [], C.BIPED, flipped),
      ).toBeUndefined();
      const broken = body.map((s) => {
        if (s.group !== G.Upper) return s;
        const positions = s.positions.slice();
        for (let i = 0; i < positions.length; i += 3)
          if (
            sign * positions[i] > 15 &&
            positions[i + 1] > 5 &&
            positions[i + 2] > 50
          )
            positions[i + 1] -= 0.3;
        return { ...s, positions };
      });
      expect(
        fitBlankShoulders(broken, refined, [], C.BIPED, loadout),
      ).toBeUndefined();
    }
  },
  90000,
);

itWithModels(
  'fits the Mad Cat launchers to the blank towers without claiming printed tubes',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['mad-cat-prime']);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('mad-cat-pathfinder');
    expect(record.approved).toBe(false);
    expect(record.review).toContain('strip-unlabeled:mad-cat-pathfinder');
    for (const level of ['studio', 'board'] as const) {
      const body = readGalleryLevel(job.asset, level, directory);
      const { table, stockPlacements, removals, warnings, sectionIssues } =
        record.levels[level];
      expect(removals.some((r) => r.openings)).toBe(false);
      const towers = table.hardpoints.filter((s) => s.podFace);
      expect(towers).toHaveLength(2);
      for (const [sign, section, arm, location] of [
        [-1, S.LEFT_TORSO, S.LEFT_UPPER_ARM, L.LEFT_TORSO],
        [1, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, L.RIGHT_TORSO],
      ] as const) {
        expect(warnings).toContain('strip-launcher:' + location + ':front:0/1');
        const tower = towers.find((s) => s.location === location)!;
        const face = tower.podFace!;
        expect(face.profile).toBeUndefined();
        expect(face.width * tower.anchor.rest.scale).toBeCloseTo(9.59, 1);
        expect(face.height * tower.anchor.rest.scale).toBeCloseTo(9.54, 1);
        const [x, y, z] = seatContact(tower);
        expect(sign * x).toBeCloseTo(11.18, 1);
        expect(y).toBeCloseTo(5.26, 1);
        expect(z).toBeCloseTo(46.73, 1);
        const local = stockPlacements.filter((p) => p.section === section);
        expect(local).toHaveLength(2);
        expect(local.filter((p) => p.hardpointId === tower.id)).toHaveLength(1);
        const rack = local.find((p) => isLauncherStyle(p.style))!;
        expect(rack.hardpointId).toBe(tower.id);
        expect(launcherOpenings(rack.style)).toBe(20);
        const cut = (s: S) =>
          stripMesh(
            segmentBodySurfaces(
              body,
              sectionSubtree(s, C.BIPED),
              table.sectionCuts!,
            ).surfaces,
            G.Upper,
          );
        const afterArm = cut(arm),
          afterSide = cut(section);
        for (const lateral of [6.391, 11.18, 15.9])
          for (const height of [42, 46.73, 51.4]) {
            const sample = (mesh: typeof afterArm, dir: number = sign) =>
              frontFace(mesh, undefined, dir * lateral, height, 1).depth;
            expect(sample(afterArm)).toBeCloseTo(y, 3);
            expect(sample(afterSide)).toBe(-Infinity);
            expect(sample(afterSide, -sign)).toBeCloseTo(y, 3);
          }
      }
      expect(sectionIssues).toEqual([]);
    }
    await expectListedGaps(record);
    expect(row.clear).toBe(row.variants - listedVariants(record).length);
    expect(record.checks.custom).toBe(true);
    expect(record.checks.registration).toBe(true);
  },
  90000,
);
