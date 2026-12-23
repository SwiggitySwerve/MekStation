/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  IDENTITY_FRAME,
  composeFrames,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { heldToolPlan } from '../gallery/heldTool';
import { prepareBody } from '../gallery/prepare';
import { joinReplacementArm } from '../gallery/replacementArm';
import { verifyGalleryResult } from '../gallery/results';
import {
  canTransferRetractedRail,
  canTransferVariantTool,
  pairedRetractedTransfer,
  recoverRetractedTransfer,
} from '../gallery/retractedTransfer';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import {
  shellTree,
  shellWitness,
  witnessedShell,
} from '../gallery/stripShellGeometry';
import { verifiedVariantRail } from '../gallery/variantRail';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const invictus = 'preta-c-prt-o-invictus';
const exanimus = 'preta-c-prt-ou-exanimus';
const comminus = 'preta-c-prt-oc-comminus';
const instance = 'mount:recovered:retractable-blade:Left Arm@4,5,6,7';

itWithModels(
  'recovers each labeled Preta sliding forearm at the shared elbow, preserving the original hand and rail at both levels',
  async () => {
    const {
      job: { body },
    } = exactGalleryPrint(invictus);
    const carrier = await readHeldPrint(invictus, comminus);
    expect(canTransferRetractedRail(body)).toBe(true);
    for (const id of [invictus, exanimus]) {
      const donor = await readHeldPrint(invictus, id);
      expect(canTransferVariantTool(body, comminus, id, donor.roster)).toBe(
        true,
      );
      expect(canTransferVariantTool(body, comminus, id, carrier.roster)).toBe(
        false,
      );
      expect(canTransferVariantTool(body, id, comminus, donor.roster)).toBe(
        false,
      );
      expect(
        pairedRetractedTransfer(carrier, donor, {
          ...body,
          models: [...body.models, donor.asset],
        }),
      ).toBeUndefined();
      const missing = donor.geometry.sections.filter((s) => s !== S.LEFT_HAND);
      expect(
        pairedRetractedTransfer(
          carrier,
          { ...donor, geometry: { ...donor.geometry, sections: missing } },
          body,
        ),
      ).toBeUndefined();
      const pair = pairedRetractedTransfer(carrier, donor, body);
      expect(pair).toBeDefined();
      for (const level of LEVELS) {
        const {
          held,
          donor: original,
          sourceToFit,
          supports,
          supportShells,
          clearance,
        } = pair![level];
        expect(original.modelId).toBe(id);
        expect(held.modelId).toBe(comminus);
        expect(held.instanceId).toBe(instance);
        expect(held.owner).toBe(S.LEFT_FOREARM);
        expect(held.grip).toEqual({
          ...composeFrames(sourceToFit, original.grip),
          scale: 1,
        });
        expect(held.grip.forward[2]).toBeCloseTo(
          id === invictus ? 0 : -0.342,
          2,
        );
        expect(sourceToFit.scale).toBeCloseTo(
          id === invictus ? 0.996 : 0.962,
          2,
        );
        expect(clearance).toBeGreaterThan(2);
        expect(supportShells).toHaveLength(14);
        expect(new Set(supportShells).size).toBe(supportShells.length);
        expect(supportShells).not.toContain(original.shell);
        const source = stripMesh(donor[level], G.Upper),
          bare = stripMesh(original.body, G.Upper),
          edit = new StripEdits(bare);
        const parts = supportShells.map(
          (i) => witnessedShell(bare, shellWitness(source.shells[i]))!,
        );
        expect(edit.remove(parts.flatMap((p) => p.triangles))).toBe(true);
        const moved = transformByFrame(
          edit.removed(original.body),
          sourceToFit,
        );
        expect(surfaceDigest(moved)).toBe(surfaceDigest(supports));
        expect(surfaceDigest(held.tool)).toBe(
          surfaceDigest(transformByFrame(original.tool, sourceToFit)),
        );
        const blade = meshTree(held.tool),
          shells = stripMesh(held.body, G.Upper).shells;
        expect(shells).toHaveLength(
          stripMesh(carrier[level], G.Upper).shells.length - 5 + 14,
        );
        const strip = { surfaces: held.body, removals: [], warnings: [] };
        const plan = heldToolPlan(held, strip, carrier.geometry);
        expect(plan).toBeDefined();
        const cuts = plan!.refined;
        for (const part of [
          S.LEFT_HAND,
          S.LEFT_FOREARM,
          S.LEFT_UPPER_ARM,
          S.LEFT_SHOULDER,
          S.LEFT_TORSO,
          S.RIGHT_TORSO,
        ]) {
          const loss = sectionSubtree(part, carrier.geometry.configuration);
          const cut = segmentBodySurfaces(held.body, loss, cuts);
          expect(cut.removedTriangles).toBeGreaterThan(0);
          expect(crosses(blade, meshTree(cut.surfaces))).toBe(
            !loss.includes(S.LEFT_FOREARM),
          );
          expect(
            countOpenSeams(
              held.body,
              cut.surfaces,
              cuts.filter((c) => loss.includes(c.section)),
            ),
          ).toBe(0);
        }
        expect(
          heldToolPlan(
            { ...held, sourceToFit: IDENTITY_FRAME },
            strip,
            carrier.geometry,
          ),
        ).toBeUndefined();
      }
    }
  },
  120000,
);

itWithModels(
  'rejects a displaced shoulder even while it still touches both the torso and upper arm',
  async () => {
    const carrier = await readHeldPrint(invictus, comminus),
      donor = await readHeldPrint(invictus, exanimus);
    const replay = (board: typeof carrier.board) =>
      recoverRetractedTransfer(
        carrier.asset,
        board,
        donor.asset,
        donor.board,
        MountLevel.Board,
        instance,
      );
    const transfer = replay(carrier.board);
    expect(transfer).toBeDefined();
    const { held, supports, pod } = transfer!;
    const installed = stripMesh(held.body, G.Upper);
    const detach = new StripEdits(installed);
    const branch = stripMesh(supports, G.Upper).shells.map(
      (s) => witnessedShell(installed, shellWitness(s))!,
    );
    expect(detach.remove(branch.flatMap((s) => s.triangles))).toBe(true);
    const rest = detach.apply(held.body);
    expect(
      surfaceDigest(joinReplacementArm(rest, pod!.upper, supports, held.tool)!),
    ).toBe(surfaceDigest(held.body));
    // A single contact is insufficient if it is on the wrong shell.
    expect(
      joinReplacementArm(rest, pod!.shoulder, supports, held.tool),
    ).toBeUndefined();
    // A tool occupying its housing's joint would jab into the upper arm.
    expect(
      joinReplacementArm(rest, pod!.upper, supports, supports),
    ).toBeUndefined();
    const source = stripMesh(carrier.board, G.Upper),
      edit = new StripEdits(source);
    expect(edit.remove(source.shells[3].triangles)).toBe(true);
    const shifted = transformByFrame(edit.removed(carrier.board), {
      ...IDENTITY_FRAME,
      origin: [0, 0.8, 0],
    });
    const ball = meshTree(shifted);
    expect([0, 4].every((i) => crosses(ball, shellTree(source, i)))).toBe(true);
    expect(replay([...edit.apply(carrier.board), ...shifted])).toBeUndefined();
  },
  60000,
);

itWithModels(
  'keeps the Comminus carrier and replays the measured blade of each requesting variant',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(invictus);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record.stockId).toBe(comminus);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      requested: 4,
      paired: 4,
      removals: true,
      geometry: false,
    });
    const listed = listedVariants(record);
    expect(result.row.clear).toBe(record.variants.length - listed.length);
    expect(record.variants.filter((v) => v.rail).map((v) => v.stockId)).toEqual(
      [invictus, exanimus],
    );
    verifyGalleryResult(job, JSON.parse(JSON.stringify(result)), false);
    const selected = job.body.models.find((m) => m.id === comminus)!;
    for (const v of record.variants) {
      expect(v.clear).toBe(!listed.includes(v.stockId));
      // A variant with its own blade has room for all its guns.
      if (v.rail) expect(v.clear).toBe(true);
      if (!v.rail) {
        expect(v.heldTool).toBeUndefined();
        continue;
      }
      expect(v.rail.donorId).toBe(v.stockId);
      expect(v.heldTool).toBe(instance);
      for (const level of LEVELS) {
        const p = v.rail[level],
          main = record.levels[level];
        expect(main.heldTool).toBeUndefined();
        expect(main.table.sections).not.toContain(S.LEFT_HAND);
        expect(
          main.table.hardpoints.filter((s) => s.location === L.LEFT_ARM),
        ).toHaveLength(2);
        expect(p.sectionCuts.map((c) => c.section)).toContain(S.LEFT_HAND);
        expect(p.armSeat).toMatchObject({
          location: L.LEFT_ARM,
          section: S.LEFT_FOREARM,
        });
        expect(p.lostWith).toEqual(
          expect.arrayContaining([
            S.LEFT_SHOULDER,
            S.LEFT_TORSO,
            S.LEFT_FOREARM,
            S.LEFT_UPPER_ARM,
          ]),
        );
        expect(p.lostWith).not.toContain(S.LEFT_HAND);
        expect(p.carrierHash).toBe(main.surfaceHash);
        expect(
          new Set([p.carrierHash, p.bodyHash, p.stockHash, p.emptyHash]).size,
        ).toBe(4);
        const bad = {
          ...p.source,
          sourceToFit: { ...p.source.sourceToFit, scale: 1 },
        };
        expect(
          verifiedVariantRail(
            job.body,
            selected,
            main,
            level,
            v.stockId,
            instance,
            { ...v.rail, [level]: { ...p, source: bad } },
          ),
        ).toBe(false);
      }
    }
    await expectListedGaps(record);
    expect(record.review).toEqual([]);
  },
  180000,
);
