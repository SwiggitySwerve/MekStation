/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { maskedRackCuts } from '../gallery/cutsMaskedRack';
import { readGalleryJobs } from '../gallery/inputs';
import { repairLegs } from '../gallery/repairLegs';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function source() {
  const ids = ['k', 'kb', 'm', 'ma', 'v', 'va'].map((s) => 'orion-on1-' + s);
  const { jobs, recipes, directory } = readGalleryJobs([], ids);
  expect(jobs).toHaveLength(1);
  const [job] = jobs;
  expect(job.body.variantIds).toEqual(ids);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of ids) rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  return (['studio', 'board'] as const).map((level) => {
    const { strip, paired } = print[level];
    const { refined } = galleryCutPlan(strip.surfaces, print.geometry);
    const { surfaces, cuts } = repairLegs(strip.surfaces, refined, C.BIPED)!;
    return { surfaces, cuts, paired };
  });
}
let cached: ReturnType<typeof source> | undefined;
const fixture = () => (cached ??= source());

itWithModels(
  'severs the fused Orion sleeve ahead of the elbow and keeps the opposite forearm and torso intact',
  async () => {
    for (const { surfaces, cuts, paired } of await fixture()) {
      const fitted = maskedRackCuts(surfaces, cuts, paired)!;
      const damage = (root: S) => {
        const omitted = sectionSubtree(root, C.BIPED);
        const active = fitted.filter((c) => omitted.includes(c.section));
        const after = segmentBodySurfaces(surfaces, omitted, active);
        expect(countOpenSeams(surfaces, after.surfaces, active)).toBe(0);
        return stripMesh(after.surfaces, G.Upper);
      };
      const before = stripMesh(surfaces, G.Upper);
      const depth = (m: typeof before, x: number, z: number) =>
        frontFace(m, undefined, x, z, 1).depth;
      const distal = damage(S.RIGHT_FOREARM);
      const arm = damage(S.RIGHT_UPPER_ARM);
      const torso = damage(S.RIGHT_TORSO);
      // The former shell selector leaves a silver sleeve ending at y=8.34.
      // The attached elbow brace reaches y=3.52. Keep it behind the new cap.
      for (const [x, z] of [
        [18, 29.15],
        [17, 28.5],
        [19, 30],
      ]) {
        expect(depth(before, x, z)).toBeGreaterThan(16);
        expect(depth(distal, x, z)).toBeGreaterThan(3.52);
        expect(depth(distal, x, z)).toBeLessThan(4);
        expect(depth(arm, x, z)).toBe(-Infinity);
        expect(depth(torso, x, z)).toBe(-Infinity);
      }
      for (const [x, z] of [
        [16, 33],
        [17, 35],
        [-18, 29.7],
        [8.16, 37.83],
      ]) {
        const prior = depth(before, x, z);
        expect(Number.isFinite(prior)).toBe(true);
        expect(depth(distal, x, z)).toBeCloseTo(prior, 4);
      }
    }
  },
  90000,
);

itWithModels(
  'retains the proved whole-shell selector when the measured forearm socket is missing',
  async () => {
    for (const { surfaces, cuts, paired } of await fixture()) {
      const without = paired.filter((p) => p.location !== L.RIGHT_ARM);
      const fallback = maskedRackCuts(surfaces, cuts, without)!;
      const wrist = fallback.find((c) => c.section === S.RIGHT_FOREARM)!;
      expect(wrist.mode).toBe(Mode.REMOVE_SHELLS);
      const after = segmentBodySurfaces(surfaces, [S.RIGHT_FOREARM], [wrist]);
      expect(after.capTriangles).toBe(0);
      expect(
        frontFace(stripMesh(after.surfaces, G.Upper), undefined, 18, 29.15, 1)
          .depth,
      ).toBeCloseTo(8.34, 1);
    }
  },
  90000,
);
