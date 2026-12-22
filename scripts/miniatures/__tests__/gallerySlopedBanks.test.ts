/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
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
import { readGalleryJobs } from '../gallery/inputs';
import { pairPrint } from '../gallery/pairedPrint';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { completeRemoval, selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function source(id: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const roster = await readGalleryRoster(id, C.BIPED);
  const pick = selectGalleryPrint(
    job,
    recipes,
    new Map([[id, roster]]),
    directory,
  );
  return { pick, roster };
}

for (const [id, count] of [
  ['archer-arc-2r', 20],
  ['vulture-prime', 28],
] as const) {
  itWithModels(
    'keeps the complete casing with its flank and leaves a uniformly blank web on ' +
      id,
    async () => {
      const { pick } = await source(id);
      for (const { strip, paired } of [pick.studio, pick.board]) {
        const { surfaces } = strip;
        const { refined } = galleryCutPlan(surfaces, pick.geometry);
        const cuts = registerTorsoCollars(surfaces, refined, paired, C.BIPED);
        const bare = stripMesh(surfaces, G.Upper);
        for (const [sign, section, arm, location] of [
          [-1, S.LEFT_TORSO, S.LEFT_UPPER_ARM, L.LEFT_TORSO],
          [1, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, L.RIGHT_TORSO],
        ] as const) {
          const omit = (s: S) =>
            stripMesh(
              segmentBodySurfaces(surfaces, sectionSubtree(s, C.BIPED), cuts)
                .surfaces,
              G.Upper,
            );
          const withoutArm = omit(arm),
            withoutSide = omit(section);
          // The inboard lip and its rear support are outside the bore grid.
          // A cut fitted to the holes alone leaves a narrow vertical shard.
          for (const x of [3.85, 4, 6.2]) {
            const hit = (model: typeof bare) =>
              frontFace(model, undefined, sign * x, 48, 1).depth;
            expect(hit(bare)).toBeGreaterThan(-15);
            expect(hit(withoutArm)).toBeCloseTo(hit(bare), 4);
            expect(hit(withoutSide)).toBe(-Infinity);
          }
          const panel = paired.find((r) => r.location === location)!.face!;
          const paint = new Set();
          for (let i = -4; i <= 4; i++)
            for (let j = -4; j <= 4; j++) {
              const [x, , z] = applyFrame(panel.frame, [
                (panel.width * i) / 11,
                0,
                (panel.height * j) / 11,
              ]);
              const t = frontFace(bare, undefined, x, z, 1).triangle!;
              paint.add(bare.materialByTriangle[t]);
            }
          expect([...paint]).toHaveLength(1);
        }
      }
    },
    90000,
  );
  itWithModels(
    'closes the actual sloped banks on ' +
      id +
      ' while preserving unresolved source evidence',
    async () => {
      const { pick } = await source(id);
      expect(pick.asset.designId).toBeUndefined();
      expect(completeRemoval(pick.score)).toBe(false);
      const otherMatches = pick.studio.paired.filter((p) => !p.openings).length;
      expect(pick.score.paired - otherMatches).toBe(count === 20 ? 2 : 0);
      for (const { paired, original, strip } of [pick.studio, pick.board]) {
        const before = stripMesh(original, G.Upper),
          after = stripMesh(strip.surfaces, G.Upper);
        for (const [sign, location] of [
          [-1, L.LEFT_TORSO],
          [1, L.RIGHT_TORSO],
        ] as const) {
          const pair = paired.filter((p) => p.location === location);
          expect(pair).toHaveLength(1);
          const [pod] = pair;
          expect(pod.openings).toBe(count);
          expect(pod.face?.wells).toHaveLength(count);
          expect(pod.capTriangles).toBeGreaterThan(0);
          expect(pod.center[0] * sign).toBeGreaterThan(5);
          expect(pod.center[2]).toBeGreaterThan(44);
          const shortfall = 'strip-launcher:' + location + ':front:0/1';
          if (count === 20) expect(strip.warnings).not.toContain(shortfall);
          else {
            expect(strip.warnings).toContain(shortfall);
            expect(strip.warnings).toContain(
              'source-bank-count:' + location + ':28/20',
            );
          }
          // Shoot through each measured mouth. The original tips stand out,
          // the holes recede, and the empty panel must now be flush at every ray.
          // The fitted board seat can use the paired studio outline. Each
          // raw repair has its own independently measured tip height.
          const raw = strip.removals.find((r) => r.location === location)!;
          const face = raw.face!;
          for (const well of face.wells!) {
            const [x, y, z] = applyFrame(face.frame, [
              well.x,
              -raw.reach!,
              well.z,
            ]);
            const oldDepth = frontFace(before, undefined, x, z, 1).depth;
            const newDepth = frontFace(after, undefined, x, z, 1).depth;
            expect(newDepth).toBeCloseTo(y, 2);
            expect(
              (oldDepth - newDepth) * (count === 20 ? 1 : -1),
            ).toBeGreaterThan(0.1);
          }
        }
      }
    },
    90000,
  );
}

itWithModels(
  'declines both banks when just one board plate moves',
  async () => {
    const { pick, roster } = await source('archer-arc-2r');
    const board = pick.board.original.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        if (positions[i] < -3 && positions[i + 2] > 41) positions[i] -= 1;
      return { ...s, positions };
    });
    const before = surfaceDigest(board);
    const status = rosterStatus(roster, false);
    const result = pairPrint({
      studio: pick.studio.original,
      board,
      geometry: pick.geometry,
      identified: false,
      roster,
      status,
      variants: [status.weapons],
    });
    for (const { strip } of [result.studio, result.board]) {
      expect(strip.removals.some((p) => p.openings)).toBe(false);
      expect(strip.warnings).toContain('strip-launcher:Left Torso:front:0/1');
    }
    expect(surfaceDigest(board)).toBe(before);
  },
  90000,
);
