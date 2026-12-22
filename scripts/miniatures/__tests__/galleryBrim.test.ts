/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { registerTorsoAttachments } from '../gallery/cutsAttachments';
import { registerHelmetCrown } from '../gallery/cutsCrown';
import { registerPodShoulders } from '../gallery/podBounds';
import { prepareBody } from '../gallery/prepare';
import { rosterStatus } from '../gallery/rosters';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { pairToolPrint } from '../gallery/toolPrint';
import { countOpenSeams } from '../gallery/verifySeams';
import { readHeldPrint } from './galleryHeldTool.test-support';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// The blue corners use the same armor paint as the shoulders. Compare the
// whole glass-bearing shell, including unpainted triangles and winding.
function helmet(mesh: IStripMesh) {
  const parts = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  return parts
    .flatMap((s) => s.triangles)
    .map((t) => {
      const corners = Array.from(mesh.indices.subarray(3 * t, 3 * t + 3), (v) =>
        mesh.positions.subarray(3 * v, 3 * v + 3).join(','),
      );
      return [mesh.materialByTriangle[t], ...corners].join(' ');
    })
    .sort();
}

const id = 'buccaneer-bcn-3r';
const six = 'buccaneer-bcn-6w';
const print = galleryPrintFixture(id, undefined, six);
itWithModels(
  'keeps both Buccaneer brim corners through torso loss and takes the entire helmet only with the head',
  async () => {
    const p = await print();
    const { job, recipes, directory } = exactGalleryPrint(id, six);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('buccaneer-bcn-6w');
    expect(record.modelId).toBe(p.asset.id);
    for (const level of ['studio', 'board'] as const) {
      const { table, surfaceHash, sectionIssues, registrationIssues } =
        record.levels[level];
      const {
        strip: { surfaces: body },
        paired,
      } = p[level];
      expect(surfaceDigest(body)).toBe(surfaceHash);
      const cuts = table.sectionCuts!;
      const before = stripMesh(body, G.Upper);
      const crown = helmet(before);
      expect(crown.length).toBeGreaterThan(600);
      const head = segmentBodySurfaces(body, [S.HEAD], cuts);
      const headless = stripMesh(head.surfaces, G.Upper);
      for (const [section, location] of [
        [S.LEFT_TORSO, L.LEFT_TORSO],
        [S.RIGHT_TORSO, L.RIGHT_TORSO],
      ] as const) {
        const omitted = sectionSubtree(section, table.configuration);
        const after = segmentBodySurfaces(body, omitted, cuts);
        const damaged = stripMesh(after.surfaces, G.Upper);
        const surviving = helmet(damaged);
        expect(surviving).toHaveLength(crown.length);
        expect(surviving).toEqual(crown);
        expect(
          countOpenSeams(
            body,
            after.surfaces,
            cuts.filter((c) => omitted.includes(c.section)),
          ),
        ).toBe(0);
        // Probe all five floors in both chest banks, not just the seat center.
        const racks = paired.filter(
          (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
        );
        expect(racks).toHaveLength(2);
        for (const rack of racks) {
          const face = rack.face!;
          expect(face.wells).toHaveLength(5);
          for (const well of face.wells!) {
            const [x, y, z] = applyFrame(face.frame, [
              well.x,
              -rack.reach!,
              well.z,
            ]);
            const depth = (mesh: IStripMesh) =>
              frontFace(mesh, undefined, x, z, 1).depth;
            expect(depth(headless)).toBeCloseTo(y, 3);
            if (rack.location === location)
              expect(depth(damaged)).toBeLessThan(y - 0.5);
            else expect(depth(damaged)).toBeCloseTo(y, 3);
          }
        }
      }
      // Only the back-mounted antenna survives above the shoulder line.
      expect(headless.protectedFaces.size).toBe(0);
      const high = headless.shells.filter((s) => s.hi[2] > 41.5);
      expect(high).toHaveLength(1);
      expect(high[0].hi[2]).toBeCloseTo(49.5, 3);
      expect(high[0].hi[1]).toBeLessThan(-4);
      expect(sectionIssues).toEqual([]);
      expect(registrationIssues).toEqual([]);
    }
  },
  90000,
);

for (const [model, expected] of [
  [id, { studio: 3238, board: 982 }],
  ['buccaneer-bcn-5w', { studio: 1502, board: 714 }],
] as const) {
  itWithModels(
    'retains the separate antenna and removes the full brim on the hatchet print ' +
      model,
    async () => {
      const source = await readHeldPrint(id, model);
      const { configuration } = source.geometry;
      const status = rosterStatus(source.roster, false);
      const pair = pairToolPrint({
        ...source,
        identified: true,
        status,
        variants: [status.weapons],
      });
      expect(pair).toBeDefined();
      for (const level of ['studio', 'board'] as const) {
        const { strip, cutPlan, paired } = pair![level];
        const body = strip.surfaces;
        const sides = registerTorsoCollars(
          body,
          cutPlan!.refined,
          paired,
          configuration,
        );
        const initial = registerPodShoulders(body, sides, paired);
        const cuts = registerTorsoAttachments(
          body,
          initial,
          paired,
          configuration,
        );
        const before = stripMesh(body, G.Upper);
        const crown = helmet(before);
        expect(crown.length).toBeGreaterThan(600);
        for (const section of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
          const lost = sectionSubtree(section, configuration);
          const damage = segmentBodySurfaces(body, lost, cuts);
          const damaged = stripMesh(damage.surfaces, G.Upper);
          const contacts = new ShellContacts(damaged);
          expect(
            damaged.shells
              .filter((s) => s.hi[2] > 41 && !contacts.neighbors(s.id).length)
              .map((s) => s.triangles.length),
          ).toEqual([]);
          const kept = helmet(damaged);
          expect(kept).toHaveLength(crown.length);
          expect(kept).toEqual(crown);
          for (const {
            center: [x, y, z],
            location,
          } of paired) {
            const depth = frontFace(damaged, undefined, x, z, 1).depth;
            if (
              (location === L.RIGHT_TORSO || location === L.RIGHT_ARM) &&
              section === S.RIGHT_TORSO
            )
              expect(depth).toBeLessThan(y - 0.5);
            else expect(depth).toBeCloseTo(y, 3);
          }
          expect(
            countOpenSeams(
              body,
              damage.surfaces,
              cuts.filter((c) => lost.includes(c.section)),
            ),
          ).toBe(0);
        }
        const damage = segmentBodySurfaces(body, [S.HEAD], cuts);
        const headless = stripMesh(damage.surfaces, G.Upper);
        expect(damage.removedTriangles).toBe(expected[level]);
        expect(damage.capTriangles).toBe(0);
        expect(headless.protectedFaces.size).toBe(0);
        const above = headless.shells.filter((s) => s.hi[2] > 47);
        expect(above).toHaveLength(1);
        expect(above[0].hi[2]).toBeCloseTo(49.5, 3);
        expect(above[0].hi[1]).toBeLessThan(-6);
        // A known head seat invalidates the independent helmet proposal.
        const conflict = [...paired, { ...paired[0], location: L.HEAD }];
        expect(
          registerHelmetCrown(body, initial, configuration, before, conflict),
        ).toBe(initial);
      }
    },
    90000,
  );
}
