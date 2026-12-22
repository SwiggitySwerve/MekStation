/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { nestedLeg } from '../gallery/cutsLegSeams';
import { retainsStump } from '../gallery/cutsNested';
import { clearArmShards } from '../gallery/cutsShard';
import { selectsExactly } from '../gallery/cutsShell';
import { repairFragments } from '../gallery/repairFragments';
import { repairLegs } from '../gallery/repairLegs';
import { registerRoofLaunchers } from '../gallery/roofLaunchers';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import {
  closedCascade,
  createSectionGeometryCheck,
} from '../gallery/verifySections';
import { printWithToolRetained } from './galleryHeldTool.test-support';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function pose(
  ref: string,
  configuration = C.BIPED,
  level: 'studio' | 'board' = 'board',
  fixture = galleryPrintFixture(ref, configuration),
  retainTool = false,
) {
  const pick = await fixture();
  const { strip, cutPlan, paired } = (
    retainTool ? printWithToolRetained(pick) : pick
  )[level];
  const { seed, refined } =
    cutPlan ?? galleryCutPlan(strip.surfaces, pick.geometry);
  const repair =
    repairLegs(strip.surfaces, refined, configuration) ??
    repairFragments(strip.surfaces, refined, configuration);
  const body = repair?.surfaces ?? strip.surfaces;
  const collars = registerTorsoCollars(
    body,
    repair?.cuts ?? refined,
    paired,
    configuration,
  );
  const launchers = registerRoofLaunchers(body, collars, paired, configuration);
  const cuts = clearArmShards(body, launchers, configuration);
  const check = createSectionGeometryCheck(body);
  const find = (id: S) => cuts.find((c) => c.section === id)!;
  // These are actual connected components in the selected artist print.
  // Compare every retained piece, including small toes and internal inserts.
  const exact = (cut: ISectionCut, ids: number[]) => {
    const mesh = stripMesh(body, cut.group);
    expect(cut.mode).toBe(Mode.REMOVE_SHELLS);
    expect(
      selectsExactly(
        body,
        mesh,
        cut,
        ids.map((i) => mesh.shells[i]),
      ),
    ).toBe(true);
  };
  return {
    body,
    check,
    cuts,
    seed,
    find,
    exact,
    repair,
    launchers,
    paired,
  };
}

describe('open artist limb sections', () => {
  const aresId = 'ares-ars-v1-zeus';
  const ares = galleryPrintFixture(aresId, C.TRIPOD);
  itWithModels(
    'keeps the center-torso chin gun and both center tubes when the Hades head or either flank is lost',
    async () => {
      for (const level of ['studio', 'board'] as const) {
        const { body, launchers, paired, check } = await pose(
          aresId,
          C.TRIPOD,
          level,
          ares,
        );
        const result = clearArmShards(body, launchers, C.TRIPOD, paired);
        const before = stripMesh(body, G.Upper);
        const chin = paired.find(
          (r) => r.location === L.CENTER_TORSO && r.axis,
        )!;
        const center = [chin.center, [-2.55, 0, 32.9], [2.55, 0, 32.9]];
        for (const section of [S.HEAD, S.LEFT_TORSO, S.RIGHT_TORSO]) {
          const omitted = sectionSubtree(section, C.TRIPOD);
          const wall = result.find((c) => c.section === section)!;
          expect(check(wall)).toEqual([]);
          expect(closedCascade(body, result, wall, C.TRIPOD)).toBe(true);
          const lost = segmentBodySurfaces(body, omitted, result);
          const after = stripMesh(lost.surfaces, G.Upper);
          for (const [x, , z] of center) {
            const expected = frontFace(before, undefined, x, z, 1).depth;
            expect(expected).toBeGreaterThan(9);
            expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(
              expected,
              3,
            );
          }
          if (section === S.HEAD) {
            expect(frontFace(after, undefined, 0, 31.3, 1).depth).toBeLessThan(
              11,
            );
            continue;
          }
          const sign = section === S.LEFT_TORSO ? -1 : 1;
          for (const [xs, z] of [
            [[3.94, 5.02, 6.11, 7.2, 8.28], 33.92],
            [[4.38, 5.46], 28.83],
            [[3.94, 5.77], 30.52],
          ] as const)
            for (const x of xs) {
              expect(frontFace(after, undefined, sign * x, z, 1).depth).toBe(
                -Infinity,
              );
              expect(
                frontFace(after, undefined, -sign * x, z, 1).depth,
              ).toBeCloseTo(
                frontFace(before, undefined, -sign * x, z, 1).depth,
                3,
              );
            }
        }
      }
    },
    60000,
  );
  itWithModels(
    'keeps both complete Hatamoto-Suna legs when the thighs touch at the center',
    async () => {
      const ref = 'hatamoto-suna-htm-30s';
      const fixture = galleryPrintFixture(ref);
      for (const level of ['board', 'studio'] as const) {
        const { body, find, exact, check } = await pose(
          ref,
          C.BIPED,
          level,
          fixture,
        );
        for (const [i, chain] of legChainsForConfiguration(C.BIPED).entries()) {
          const [thigh, shin, foot] = [chain.thigh, chain.shin, chain.foot].map(
            find,
          );
          const own = i ? [15, 16, 17, 18, 22] : [11, 12, 13, 14, 20];
          exact(thigh, own);
          exact(shin, own.slice(1));
          exact(foot, own.slice(3));
          expect([thigh, shin, foot].flatMap(check)).toEqual([]);
          expect(nestedLeg(body, thigh, [shin, foot])).toBe(true);
          expect(nestedLeg(body, shin, [foot])).toBe(true);
        }
      }
    },
    60000,
  );
  itWithModels(
    'takes each raised Ares battery, rail and complete firing arm down to the common socket',
    async () => {
      for (const level of ['studio', 'board'] as const) {
        const { body, cuts, launchers, paired, exact, check } = await pose(
          aresId,
          C.TRIPOD,
          level,
          ares,
        );
        const mesh = stripMesh(body, G.Upper);
        const sides = [
          [L.LEFT_ARM, S.LEFT_UPPER_ARM, S.LEFT_TORSO, -1],
          [L.RIGHT_ARM, S.RIGHT_UPPER_ARM, S.RIGHT_TORSO, 1],
        ] as const;
        const racks = paired.filter((r) => r.openings === 20);
        expect(racks).toHaveLength(2);
        const other = paired.filter((r) => r.openings !== 20);
        expect(
          clearArmShards(body, launchers, C.TRIPOD, [...other, racks[0]]),
        ).toEqual(cuts);
        const result = clearArmShards(body, launchers, C.TRIPOD, paired);
        for (const [, upper, side, sign] of sides) {
          const arm = result.find((c) => c.section === upper)!;
          const torso = result.find((c) => c.section === side)!;
          const owned = mesh.shells.filter(
            (s) => sign * (sign < 0 ? s.hi[0] : s.lo[0]) > 7.9,
          );
          expect(owned.some((s) => s.hi[2] > 43)).toBe(true);
          expect(owned.some((s) => s.lo[2] < 25)).toBe(true);
          expect(check(arm)).toEqual([]);
          exact(
            arm,
            owned.map((s) => s.id),
          );
          expect(closedCascade(body, result, torso, C.TRIPOD)).toBe(true);
        }
      }
    },
    60000,
  );
  for (const [ref, left, right] of [
    [
      'reconquista-unknown',
      [1, 2, 3, 4, 5, 6, 7, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26],
      [8, 9, 10, 11, 12, 13, 14, 16, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36],
    ],
    [
      'rokurokubi-rk-4k',
      [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      [17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27],
    ],
  ] as const) {
    itWithModels(
      'keeps each complete leg on its own side on ' + ref,
      async () => {
        const fixture = galleryPrintFixture(ref);
        for (const level of ['board', 'studio'] as const) {
          const { body, check, find, exact, repair } = await pose(
            ref,
            C.BIPED,
            level,
            fixture,
            ref === 'rokurokubi-rk-4k',
          );
          expect(repair?.repairs.map((r) => r.section)).toEqual([
            ref === 'reconquista-unknown' ? S.RIGHT_THIGH : S.RIGHT_HAND,
          ]);
          for (const [i, chain] of legChainsForConfiguration(
            C.BIPED,
          ).entries()) {
            const row = [chain.thigh, chain.shin, chain.foot].map(find);
            const [thigh, shin, foot] = row;
            expect(row.flatMap(check)).toEqual([]);
            expect(nestedLeg(body, thigh, [shin, foot])).toBe(true);
            expect(nestedLeg(body, shin, [foot])).toBe(true);
            const limb = i ? right : left;
            exact(thigh, [...limb]);
            const upper =
              ref === 'reconquista-unknown'
                ? i
                  ? [8, 27, 36]
                  : [1, 17, 18]
                : i
                  ? [17, 22]
                  : [5, 10];
            exact(
              shin,
              limb.filter((id) => !upper.includes(id)),
            );
          }
        }
      },
      60000,
    );
  }

  itWithModels(
    'keeps both knees level on the joined Shadow Cat undercarriage',
    async () => {
      const { body, check, find, seed } = await pose('shadow-cat-prime');
      expect(stripMesh(body, G.Lower).shells).toHaveLength(1);
      const z = find(S.LEFT_SHIN).plane.point[2];
      for (const chain of legChainsForConfiguration(C.BIPED)) {
        const [thigh, shin, foot] = [chain.thigh, chain.shin, chain.foot].map(
          find,
        );
        expect(check(shin)).toEqual([]);
        expect(shin.mode).toBe(Mode.CLIP_AND_CAP);
        expect(shin.plane.point[2]).toBe(z);
        const original = seed.find((c) => c.section === chain.shin)!;
        expect(shin.bounds).toEqual(original.bounds);
        expect(z - foot.plane.point[2]).toBeGreaterThanOrEqual(
          (original.plane.point[2] - foot.plane.point[2]) * 0.65,
        );
        expect(nestedLeg(body, thigh, [shin, foot])).toBe(true);
        expect(nestedLeg(body, shin, [foot])).toBe(true);
        const after = segmentBodySurfaces(body, [shin.section], [shin]);
        expect(after.capTriangles).toBeGreaterThan(0);
      }
    },
    60000,
  );

  // The two bare prints retain the same right-arm shells. Artist components
  // 6–8, 68–79 and 82 survive. The inboard laser (81) now leaves with the
  // other stripped weapons and must not remain among the palm and wrist.
  const titanArm = [
    6, 7, 8, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38,
  ];
  for (const [ref, configuration, level, id, parts] of [
    ['shugenja-sja-7d', C.BIPED, 'board', S.LEFT_FOREARM, [3, 9]],
    ['titan-ii-ti-2p', C.BIPED, 'studio', S.RIGHT_UPPER_ARM, titanArm],
    ['titan-ii-ti-2p', C.BIPED, 'board', S.RIGHT_UPPER_ARM, titanArm],
  ] as const) {
    itWithModels(
      'drops the detached assembly but preserves its shoulder socket on ' +
        ref +
        ' ' +
        level,
      async () => {
        const { body, check, cuts, find, exact } = await pose(
          ref,
          configuration,
          level,
        );
        const left = id === S.LEFT_FOREARM;
        const target = find(id);
        const arm = find(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM);
        const torso = find(left ? S.LEFT_TORSO : S.RIGHT_TORSO);
        if (left) {
          const roof = cuts.filter(
            (c) => c.section === S.LEFT_TORSO && c.mode === Mode.REMOVE_SHELLS,
          );
          expect(roof).toHaveLength(1);
          exact(roof[0], [11]);
        }
        expect(check(target)).toEqual([]);
        exact(target, [...parts]);
        expect(closedCascade(body, cuts, arm, configuration)).toBe(true);
        expect(closedCascade(body, cuts, torso, configuration)).toBe(true);
        const distal = left
          ? [target]
          : cuts.filter(
              (c) =>
                c.section === S.RIGHT_FOREARM || c.section === S.RIGHT_HAND,
            );
        expect(retainsStump(body, arm, distal)).toBe(true);
      },
      60000,
    );
  }
});
