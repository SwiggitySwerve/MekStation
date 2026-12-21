/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { heldToolPlan } from '../gallery/heldTool';
import { readGalleryJobs } from '../gallery/inputs';
import {
  pairedRetractedTransfer,
  recoverRetractedTransfer,
} from '../gallery/retractedTransfer';
import { replaceShoulderPod } from '../gallery/shoulderRail';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { witnessedShell } from '../gallery/stripShellGeometry';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [reference, selected, scale, tab] of [
  ['archangel-c-ang-o-invictus', 'archangel-c-ang-oa-dominus', 1.0515, 12],
  ['deva-c-dva-o-invictus', 'deva-c-dva-ob-infernus', 1.0708, 43],
  ['malak-c-mk-o-invictus', 'malak-c-mk-ob-infernus', 1.0625, 38],
] as const) {
  itWithModels(
    'registers the complete Invictus arm on ' +
      selected +
      ' and rejects a shifted torso tab',
    async () => {
      const {
        jobs: [{ body }],
      } = readGalleryJobs([reference]);
      const carrier = await readHeldPrint(reference, selected),
        donor = await readHeldPrint(reference, reference);
      const before = surfaceDigest(carrier.board);
      const pair = pairedRetractedTransfer(carrier, donor, body);
      expect(pair).toBeDefined();
      for (const level of LEVELS) {
        const {
          held,
          donor: original,
          supportShells,
          clearance,
          sourceToFit,
        } = pair![level];
        expect(sourceToFit.scale).toBeCloseTo(scale, 2);
        expect(clearance).toBeGreaterThan(0);
        expect(new Set(supportShells).size).toBe(supportShells.length);
        expect(supportShells.length).toBeGreaterThan(10);
        expect(surfaceDigest(held.tool)).toBe(
          surfaceDigest(transformByFrame(original.tool, sourceToFit)),
        );
        const strip = { surfaces: held.body, removals: [], warnings: [] };
        const plan = heldToolPlan(held, strip, donor.geometry);
        expect(plan).toBeDefined();
        const cuts = plan!.refined,
          blade = meshTree(held.tool);
        for (const part of [
          S.LEFT_HAND,
          S.LEFT_FOREARM,
          S.LEFT_UPPER_ARM,
          S.LEFT_SHOULDER,
          S.LEFT_TORSO,
          S.RIGHT_TORSO,
        ]) {
          const loss = sectionSubtree(part, carrier.geometry.configuration);
          const removed = segmentBodySurfaces(held.body, loss, cuts);
          expect(removed.removedTriangles).toBeGreaterThan(0);
          expect(crosses(blade, meshTree(removed.surfaces))).toBe(
            !loss.includes(S.LEFT_FOREARM),
          );
          expect(
            countOpenSeams(
              held.body,
              removed.surfaces,
              cuts.filter((c) => loss.includes(c.section)),
            ),
          ).toBe(0);
        }
      }
      expect(surfaceDigest(carrier.board)).toBe(before);
      const mesh = stripMesh(carrier.board, G.Upper),
        edit = new StripEdits(mesh);
      expect(edit.remove(mesh.shells[tab].triangles)).toBe(true);
      const shifted = transformByFrame(edit.removed(carrier.board), {
        ...IDENTITY_FRAME,
        origin: [0, 0.35, 0],
      });
      const board = [...edit.apply(carrier.board), ...shifted];
      expect(
        recoverRetractedTransfer(
          carrier.asset,
          board,
          donor.asset,
          donor.board,
          MountLevel.Board,
          pair!.board.held.instanceId,
        ),
      ).toBeUndefined();
    },
    120000,
  );
}

itWithModels(
  'takes the isolated Deva collar with the stripped pod on replay',
  async () => {
    const reference = 'deva-c-dva-o-invictus',
      selected = 'deva-c-dva-ob-infernus';
    const donor = await readHeldPrint(reference, reference);
    const carrier = await galleryPrintFixture(
      reference,
      donor.geometry.configuration,
      selected,
    )();
    const blade = donor.roster.loadout.find(
      (m) => m.equipmentId === 'retractable-blade',
    )!;
    const fit = recoverRetractedTransfer(
      carrier.asset,
      carrier.board.original,
      donor.asset,
      donor.board,
      MountLevel.Board,
      blade.instanceId,
    )!;
    const { shoulderPod: pod, supports, held } = fit;
    const stripped = carrier.board.strip.surfaces;
    const source = stripMesh(stripped, G.Upper);
    const old = pod!.removed.filter((w) => witnessedShell(source, w));
    // Ten connected shells and the detached collar behind the removed PPC.
    expect(old).toHaveLength(11);
    const body = replaceShoulderPod(stripped, pod!, supports, held.tool)!;
    const after = stripMesh(body, G.Upper);
    expect(old.filter((w) => witnessedShell(after, w))).toEqual([]);
    const removed = old.reduce((n, w) => n + w.triangles, 0);
    expect(after.indices.length).toBe(
      source.indices.length -
        3 * removed +
        stripMesh(supports, G.Upper).indices.length,
    );
  },
  90000,
);
