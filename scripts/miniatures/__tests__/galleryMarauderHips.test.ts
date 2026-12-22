/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { registerTorsoAttachments } from '../gallery/cutsAttachments';
import { registerFlankPlates } from '../gallery/cutsFlankPlates';
import { legContacts } from '../gallery/cutsLegSeams';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { shellTree } from '../gallery/stripShellGeometry';
import { attached } from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function marauder() {
  const id = 'marauder-mad-3r';
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const roster = await readGalleryRoster(id, C.BIPED);
  return selectGalleryPrint(job, recipes, new Map([[id, roster]]), directory);
}

let source: ReturnType<typeof marauder> | undefined;
for (const level of ['studio', 'board'] as const) {
  itWithModels(
    'retains both complete Marauder hip assemblies after either torso loss on ' +
      level,
    async () => {
      const print = await (source ??= marauder());
      expect(print.asset.id).toBe('marauder-neutral');
      const {
        strip: { surfaces: body },
        paired,
      } = print[level];
      const before = surfaceDigest(body);
      const { refined } = galleryCutPlan(body, print.geometry);
      const collars = registerTorsoCollars(body, refined, paired, C.BIPED);
      const prior = registerTorsoAttachments(body, collars, paired, C.BIPED);
      const fitted = registerFlankPlates(body, prior, paired, C.BIPED);
      const waist = groupBounds(body, G.Lower).hi[2];
      const lower = stripMesh(body, G.Lower);
      const upper = stripMesh(body, G.Upper);
      const legs = lower.shells.filter(
        (s) => s.hi[2] === waist && (s.lo[0] > 0 || s.hi[0] < 0),
      );
      const caps = upper.shells.filter((s) => s.lo[2] === waist);
      expect(legs).toHaveLength(2);
      expect(caps).toHaveLength(3);
      const right = legs.find((s) => s.lo[0] > 0)!;
      const oldLoss = segmentBodySurfaces(
        body,
        sectionSubtree(S.RIGHT_TORSO, C.BIPED),
        prior,
      );
      expect(
        attached(shellTree(lower, right.id), G.Upper, oldLoss.surfaces),
      ).toBe(false);
      for (const side of [S.RIGHT_TORSO, S.LEFT_TORSO]) {
        const omitted = sectionSubtree(side, C.BIPED);
        const selected = fitted.filter((c) => omitted.includes(c.section));
        const { surfaces } = segmentBodySurfaces(body, omitted, fitted);
        const mesh = stripMesh(surfaces, G.Upper);
        for (const leg of legs)
          expect(attached(shellTree(lower, leg.id), G.Upper, surfaces)).toBe(
            true,
          );
        const top = Math.max(...caps.map((s) => s.hi[2]));
        const root = mesh.shells.find(
          (s) => s.lo[2] === waist && s.lo[0] < 0 && s.hi[0] > 0,
        )!;
        const retained = legContacts(mesh).component(
          root,
          mesh.shells.filter((s) => s.hi[2] <= top),
        );
        for (const { lo, hi } of caps)
          expect(retained).toContainEqual(expect.objectContaining({ lo, hi }));
        const sign = side === S.RIGHT_TORSO ? 1 : -1;
        const wall = prior.find((c) => c.section === side)!.plane.point[0];
        // No detached arm or shoulder can remain outside the torso wall.
        expect(
          mesh.shells.some(
            (s) =>
              !retained.includes(s) &&
              (sign > 0
                ? s.hi[0] > Math.fround(wall)
                : s.lo[0] < Math.fround(wall)),
          ),
        ).toBe(false);
        expect(countOpenSeams(body, surfaces, selected)).toBe(0);
      }
      expect(surfaceDigest(body)).toBe(before);
      expect(segmentBodySurfaces(body, [], fitted).surfaces).toBe(body);
      // Keep the waist height and the side of every leg, but slide the
      // lower body past the front of both sockets to break actual contact.
      const shift =
        groupBounds(body, G.Upper).hi[1] - groupBounds(body, G.Lower).lo[1] + 1;
      const broken = body.map((s) => {
        if (s.group !== G.Lower) return s;
        const positions = s.positions.slice();
        for (let i = 1; i < positions.length; i += 3) positions[i] += shift;
        return { ...s, positions };
      });
      expect(registerFlankPlates(broken, prior, paired, C.BIPED)).toBe(prior);
      expect(registerFlankPlates(body, prior, paired.slice(1), C.BIPED)).toBe(
        prior,
      );
    },
    60000,
  );
}
