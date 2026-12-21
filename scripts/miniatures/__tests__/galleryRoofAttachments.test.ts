/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { registerTorsoAttachments } from '../gallery/cutsAttachments';
import { readGalleryJobs } from '../gallery/inputs';
import { registerPodShoulders } from '../gallery/podBounds';
import { repairFragments } from '../gallery/repairFragments';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function points(
  body: readonly IMiniatureSurface[],
  includes: (x: number, y: number, z: number) => boolean,
) {
  const { positions: p, indices } = stripMesh(body, G.Upper);
  const found = new Set<string>();
  for (const v of indices) {
    const x = p[3 * v],
      y = p[3 * v + 1],
      z = p[3 * v + 2];
    if (includes(x, y, z)) found.add([x, y, z].join(','));
  }
  return found;
}

describe('roof attachments follow the supporting torso on the real artist body', () => {
  for (const [ref, model] of [
    ['archangel-c-ang-o-invictus', 'archangel-c-ang-oa-dominus'],
    ['shiro-sh-1v', 'shiro-sh-2p'],
    ['tenshi-tn-10-o', 'tenshi-tn-10-o'],
    ['warhammer-whm-6r', 'warhammer-primitive'],
  ] as const) {
    itWithModels(
      'preserves the opposite fixture and central roof on ' + model,
      async () => {
        const {
          jobs: [job],
          recipes,
          directory,
        } = readGalleryJobs([ref]);
        const rosters = new Map();
        for (const id of job.body.variantIds)
          rosters.set(id, await readGalleryRoster(id, C.BIPED));
        const pick = selectGalleryPrint(job, recipes, rosters, directory);
        expect(pick.asset.id).toBe(model);
        const outcomes = [];
        for (const level of ['studio', 'board'] as const) {
          const { strip, paired, cutPlan } = pick[level];
          const { refined } =
            cutPlan ?? galleryCutPlan(strip.surfaces, pick.geometry);
          const repair = repairFragments(strip.surfaces, refined, C.BIPED);
          const body = repair?.surfaces ?? strip.surfaces;
          if (model === 'tenshi-tn-10-o') {
            // The two narrow front trim strips on each shoulder occupy
            // the same box as the waist bearing but never touch it.
            const sides =
              level === 'studio'
                ? [
                    [1, 2, 3],
                    [6, 7, 8],
                  ]
                : [
                    [1, 2],
                    [5, 6],
                  ];
            expect(repair?.repairs.map((r) => r.shells)).toEqual(sides);
          }
          const collars = registerTorsoCollars(
            body,
            repair?.cuts ?? refined,
            paired,
            C.BIPED,
          );
          const shoulders = registerPodShoulders(body, collars, paired);
          const cuts = registerTorsoAttachments(
            body,
            shoulders,
            paired,
            C.BIPED,
          );
          const check = createSectionGeometryCheck(body);
          // Measured ranges from the uncut print, independent of the selectors.
          // The Tenshi wing can leave a low root in studio and a tall spike on board.
          const roof = (sign: number) => (x: number, y: number, z: number) =>
            model === 'archangel-c-ang-oa-dominus'
              ? sign * x > 2.9 && y < -3 && z > 49.2
              : model === 'shiro-sh-2p'
                ? sign * x > 3 && y < -2 && z > 46
                : model === 'tenshi-tn-10-o'
                  ? sign * x > 4 && y < -15.5 && z > 36
                  : sign * x > 3.1 && z > 43.5;
          const spine = (x: number, _y: number, z: number) =>
            Math.abs(x) < 2 && z > 43;
          const center = points(body, spine);
          expect(center.size).toBeGreaterThan(0);
          for (const [section, sign] of [
            [S.LEFT_TORSO, -1],
            [S.RIGHT_TORSO, 1],
          ] as const) {
            const omitted = sectionSubtree(section, C.BIPED);
            const selected = cuts.filter((c) => omitted.includes(c.section));
            const loss = segmentBodySurfaces(body, omitted, selected);
            const kept = points(body, roof(-sign));
            expect(kept.size).toBeGreaterThan(0);
            expect(points(loss.surfaces, roof(-sign))).toEqual(kept);
            expect(points(loss.surfaces, spine)).toEqual(center);
            if (model === 'archangel-c-ang-oa-dominus') {
              // The two trailing vanes attach independently to the hull.
              const vanes = (_x: number, y: number) => y < -24;
              const before = points(body, vanes);
              expect(before.size).toBeGreaterThan(0);
              expect(points(loss.surfaces, vanes)).toEqual(before);
            }
            expect(countOpenSeams(body, loss.surfaces, selected)).toBe(0);
            for (const cut of selected.filter((c) => c.section === section))
              expect(check(cut)).toEqual([]);
            outcomes.push([
              level,
              section,
              points(loss.surfaces, roof(sign)).size,
            ]);
          }

          // A central mount claiming the fixture makes that transfer unsafe.
          const blocked = registerTorsoAttachments(
            body,
            shoulders,
            [
              ...paired,
              {
                ...paired[0],
                location: L.CENTER_TORSO,
                center:
                  model === 'shiro-sh-2p' ||
                  model === 'archangel-c-ang-oa-dominus'
                    ? [-6, -8, 46]
                    : model === 'tenshi-tn-10-o'
                      ? [-9, -15, 42]
                      : [-7, 0, 46],
              },
            ],
            C.BIPED,
          );
          expect(blocked.filter((c) => c.section === S.LEFT_TORSO)).toEqual(
            shoulders.filter((c) => c.section === S.LEFT_TORSO),
          );
        }
        expect(outcomes).toEqual([
          ['studio', S.LEFT_TORSO, 0],
          ['studio', S.RIGHT_TORSO, 0],
          ['board', S.LEFT_TORSO, 0],
          ['board', S.RIGHT_TORSO, 0],
        ]);
      },
      60000,
    );
  }
  itWithModels(
    'keeps the Wendigo head launcher and clears the two rear fins on either side',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['wendigo-prime']);
      const rosters = new Map();
      for (const id of job.body.variantIds)
        rosters.set(id, await readGalleryRoster(id, C.BIPED));
      const pick = selectGalleryPrint(job, recipes, rosters, directory);
      expect(pick.asset.id).toBe('wendigo-a');
      const outcomes = [];
      for (const level of ['studio', 'board'] as const) {
        const { strip, paired, cutPlan } = pick[level];
        const body = strip.surfaces;
        const { refined } = cutPlan ?? galleryCutPlan(body, pick.geometry);
        const collars = registerTorsoCollars(body, refined, paired, C.BIPED);
        const cuts = registerTorsoAttachments(body, collars, paired, C.BIPED);
        const center = (x: number) => Math.abs(x) < 6.14;
        const intact = stripMesh(body, G.Upper);
        const face = paired.find((r) => r.location === L.HEAD)!.face!;
        expect(face.wells).toHaveLength(15);
        const before = points(body, center);
        expect(before.size).toBeGreaterThan(0);
        for (const [section, sign] of [
          [S.LEFT_TORSO, -1],
          [S.RIGHT_TORSO, 1],
        ] as const) {
          const omitted = sectionSubtree(section, C.BIPED);
          const selected = cuts.filter((c) => omitted.includes(c.section));
          const lost = segmentBodySurfaces(body, omitted, selected);
          expect(points(lost.surfaces, center)).toEqual(before);
          expect(countOpenSeams(body, lost.surfaces, selected)).toBe(0);
          const mesh = stripMesh(lost.surfaces, G.Upper);
          for (const well of face.wells!) {
            const [x, , z] = applyFrame(face.frame, [well.x, 0, well.z]);
            const depth = frontFace(intact, undefined, x, z, 1).depth;
            expect(Number.isFinite(depth)).toBe(true);
            expect(frontFace(mesh, undefined, x, z, 1).depth).toBeCloseTo(
              depth,
              4,
            );
          }
          const contacts = new ShellContacts(mesh);
          const loose = mesh.shells.filter(
            (s) =>
              sign * (s.lo[0] + s.hi[0]) > 0 &&
              s.lo[2] > 32 &&
              !contacts.neighbors(s.id).length,
          );
          outcomes.push([level, section, loose.length]);
        }
        const conflicting = [
          ...paired,
          {
            ...paired[0],
            location: L.CENTER_TORSO,
            center: [-7.3, -7, 40] as const,
          },
        ];
        expect(
          registerTorsoAttachments(body, collars, conflicting, C.BIPED),
        ).toEqual(collars);
      }
      expect(outcomes).toEqual([
        ['studio', S.LEFT_TORSO, 0],
        ['studio', S.RIGHT_TORSO, 0],
        ['board', S.LEFT_TORSO, 0],
        ['board', S.RIGHT_TORSO, 0],
      ]);
    },
    60000,
  );
});
