/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { clearArmShards } from '../gallery/cutsShard';
import { readGalleryJobs } from '../gallery/inputs';
import { repairArm } from '../gallery/repairArm';
import { repairFragments } from '../gallery/repairFragments';
import { readGalleryRoster } from '../gallery/rosters';
import { fitGallerySeats } from '../gallery/seats';
import { selectGalleryPrint, type IGalleryPrint } from '../gallery/selection';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

let print: IGalleryPrint | undefined;
async function verfolger() {
  if (print) return print;
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs(['verfolger-vr5-r']);
  const rosters = new Map();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  print = selectGalleryPrint(job, recipes, rosters, directory);
  return print;
}

function vertices(mesh: IStripMesh, parts = mesh.shells) {
  const points = new Set<string>();
  for (const s of parts)
    for (const t of s.triangles)
      for (const v of mesh.indices.subarray(t * 3, t * 3 + 3))
        points.add(
          pointKey(
            mesh.positions[3 * v],
            mesh.positions[3 * v + 1],
            mesh.positions[3 * v + 2],
          ),
        );
  return points;
}

for (const level of ['studio', 'board'] as const) {
  itWithModels(
    'removes the complete inward fist without trimming the Verfolger hip on ' +
      level,
    async () => {
      const pick = await verfolger();
      expect(pick.asset.id).toBe('verfolger-vr6-c');
      const { strip, paired } = pick[level];
      const seed = fitGalleryCuts(strip.surfaces, pick.geometry);
      const fitted = refineGalleryCuts(strip.surfaces, pick.geometry, seed);
      const repaired =
        repairFragments(strip.surfaces, fitted, C.BIPED) ??
        repairArm(strip.surfaces, fitted, C.BIPED);
      const body = repaired?.surfaces ?? strip.surfaces;
      const prior = registerTorsoCollars(
        body,
        repaired?.cuts ?? fitted,
        paired,
        C.BIPED,
      );
      const cuts = clearArmShards(body, prior, C.BIPED);
      const mesh = stripMesh(body, G.Upper);
      const lower = surfaceDigest(body.filter((s) => s.group === G.Lower));
      // Independent landmarks on the artist print. The palm and sixteen
      // finger pieces sit in front of the wrist, below the shoulder armor.
      const palm = mesh.shells.filter(
        (s) => s.lo[0] > 11 && s.lo[1] > 7 && s.hi[2] < 36,
      );
      const sleeve = mesh.shells.filter(
        (s) => !palm.includes(s) && s.lo[0] > 13 && s.hi[2] < 37,
      );
      const shoulder = mesh.shells.filter(
        (s) => s.lo[0] > 10.7 && s.hi[1] < 3 && s.hi[2] > 40,
      );
      expect([palm.length, sleeve.length, shoulder.length]).toEqual([17, 6, 2]);
      const chain = [S.RIGHT_HAND, S.RIGHT_FOREARM, S.RIGHT_UPPER_ARM];
      for (const section of [
        S.RIGHT_FOREARM,
        S.RIGHT_HAND,
        S.RIGHT_UPPER_ARM,
        S.RIGHT_TORSO,
      ]) {
        const omitted = sectionSubtree(section, C.BIPED);
        const active = cuts.filter((c) => omitted.includes(c.section));
        const result = segmentBodySurfaces(body, omitted, active);
        const after = stripMesh(result.surfaces, G.Upper);
        const kept = vertices(after);
        expect(countOpenSeams(body, result.surfaces, active)).toBe(0);
        expect(
          surfaceDigest(result.surfaces.filter((s) => s.group === G.Lower)),
        ).toBe(lower);
        const expected = [...palm];
        if (omitted.includes(S.RIGHT_FOREARM)) expected.push(...sleeve);
        if (omitted.includes(S.RIGHT_UPPER_ARM)) expected.push(...shoulder);
        expect(
          [...vertices(mesh, expected)].filter((p) => kept.has(p)).length,
        ).toBe(0);
        if (section === S.RIGHT_TORSO) continue;
        const rest = mesh.shells.filter((s) => !expected.includes(s));
        expect(result.capTriangles).toBe(0);
        expect(after.shells).toHaveLength(rest.length);
        expect(
          [...vertices(mesh, rest)].filter((p) => !kept.has(p)).length,
        ).toBe(0);
        expect(result.removedTriangles).toBe(
          expected.reduce((n, s) => n + s.triangles.length, 0),
        );
        const single = segmentBodySurfaces(body, [section], cuts);
        expect(surfaceDigest(single.surfaces)).toBe(
          surfaceDigest(result.surfaces),
        );
      }
      expect(cuts.filter((c) => !chain.includes(c.section))).toEqual(
        prior.filter((c) => !chain.includes(c.section)),
      );
      // The stock ER PPC sits on the underslung forearm housing. Losing
      // the fingers must leave its mounting surface and assignment intact.
      const seats = fitGallerySeats(body, pick.geometry, cuts, strip.removals);
      expect(seats.find((seat) => seat.id === 'ra-front')?.section).toBe(
        S.RIGHT_FOREARM,
      );
      // The elbow brushes a hip patch. Its exact opposing rim proves the
      // patch will still be supported by the leg once the elbow is gone.
      const waist = groupBounds(body, G.Lower).hi[2];
      const broken = body.map((s) => {
        if (s.group !== G.Lower) return s;
        const positions = s.positions.slice();
        for (let i = 0; i < positions.length; i += 3) {
          if (positions[i] > 0 && positions[i + 2] === waist)
            positions[i] += 0.001;
        }
        return { ...s, positions };
      });
      expect(clearArmShards(broken, prior, C.BIPED)).toEqual(prior);
    },
    60000,
  );
}
