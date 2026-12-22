/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  type ISectionCut,
  SectionCutMode as Mode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { clearArmShards } from '../gallery/cutsShard';
import { refinedHipCuts } from '../gallery/refinedHipCuts';
import { repairLegs } from '../gallery/repairLegs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const thighs = [S.LEFT_THIGH, S.RIGHT_THIGH];
const isThigh = (c: ISectionCut) => thighs.includes(c.section);

async function donor(referenceId: string, modelId: string) {
  const { job, recipes, directory } = exactGalleryPrint(referenceId, modelId);
  const stockId = job.asset.designId ?? referenceId;
  const roster = await readGalleryRoster(stockId, C.BIPED);
  return selectGalleryPrint(
    job,
    recipes,
    new Map([[stockId, roster]]),
    directory,
  );
}

for (const [referenceId, modelId] of [
  ['atlas-as7-d', 'atlas-r3'],
  ['victor-vtr-9b', 'victor-vtr-9d'],
  ['orion-on1-k', 'orion-on1-k'],
] as const) {
  let loaded: ReturnType<typeof donor> | undefined;
  for (const level of ['studio', 'board'] as const) {
    itWithModels(
      'keeps the entire pelvis and removes the correct thigh on ' +
        modelId +
        ' ' +
        level,
      async () => {
        const print = await (loaded ??= donor(referenceId, modelId));
        expect(print.asset.id).toBe(modelId);
        const { strip } = print[level];
        const { refined } = galleryCutPlan(strip.surfaces, print.geometry);
        const repair = repairLegs(strip.surfaces, refined, C.BIPED);
        const body = repair?.surfaces ?? strip.surfaces;
        // The masked rack stage also establishes the Orion knee and foot
        // selectors before the damage-only hip pass.
        const cuts = clearArmShards(
          body,
          repair?.cuts ?? refined,
          C.BIPED,
          print[level].paired,
        );
        const before = surfaceDigest(body);
        const previous = JSON.stringify(cuts);
        const next = refinedHipCuts(modelId, body, cuts);
        expect(refinedHipCuts(referenceId + '-alternate', body, cuts)).toBe(
          cuts,
        );
        const incomplete = cuts.filter((c) => c.section !== S.LEFT_SHIN);
        expect(refinedHipCuts(modelId, body, incomplete)).toBe(incomplete);
        expect(JSON.stringify(cuts)).toEqual(previous);
        expect(surfaceDigest(body)).toBe(before);
        const unaffected = cuts.filter((c) => !isThigh(c));
        expect(
          next.filter((c) => !isThigh(c)).every((c, i) => c === unaffected[i]),
        ).toBe(true);
        const lower = stripMesh(body, G.Lower);
        const upper = body.filter((s) => s.group === G.Upper);
        const wall = cuts.find((c) => c.section === S.LEFT_THIGH)!.bounds!
          .hi[0];
        const chain = thighs.map((id) => sectionSubtree(id, C.BIPED));
        const point = (p: Float32Array, v: number) =>
          pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]);
        for (const omitted of [...chain, chain.flat()]) {
          const applied = next.filter((c) => omitted.includes(c.section));
          const loss = segmentBodySurfaces(body, omitted, next);
          expect(loss.removedTriangles).toBeGreaterThan(0);
          expect(upper.every((s) => loss.surfaces.includes(s))).toBe(true);
          expect(countOpenSeams(body, loss.surfaces, applied)).toBe(0);
          const remaining = stripMesh(loss.surfaces, G.Lower);
          const kept = new Set(
            Array.from(remaining.indices, (v) => point(remaining.positions, v)),
          );
          const left = omitted.includes(S.LEFT_THIGH);
          const right = omitted.includes(S.RIGHT_THIGH);
          // Every opposite-side vertex and the whole center of the belt must survive.
          const missing = new Set<string>();
          for (const v of lower.indices) {
            const x = lower.positions[3 * v];
            if (
              Math.abs(x - wall) < 1 ||
              (!left && x < wall) ||
              (!right && x > wall)
            ) {
              const key = point(lower.positions, v);
              if (!kept.has(key)) missing.add(key);
            }
          }
          expect(missing.size).toBe(0);
          if (modelId === 'orion-on1-k') {
            // The complete hip bearing spans the midline. The narrow brackets
            // below its lower face belong to the removed thigh.
            const bearing = lower.shells.find(
              (s) =>
                s.lo[0] < wall &&
                s.hi[0] > wall &&
                s.hi[2] === groupBounds(body, G.Lower).hi[2],
            )!;
            const brackets = remaining.shells.filter(
              (s) =>
                s.lo[2] < bearing.lo[2] &&
                ((left && s.hi[0] < wall) || (right && s.lo[0] > wall)),
            );
            expect(brackets.map((s) => s.lo[2])).toEqual([]);
            expect(loss.capTriangles).toBe(0);
          } else {
            // A whole-shell cut on the simplified Victor drops the hip cap.
            expect(
              applied
                .filter(isThigh)
                .every((c) => c.mode === Mode.CLIP_AND_CAP),
            ).toBe(true);
            expect(loss.capTriangles).toBeGreaterThan(0);
          }
        }
        expect(refinedHipCuts(modelId, body, next)).toBe(next);
      },
      90000,
    );
  }
}
