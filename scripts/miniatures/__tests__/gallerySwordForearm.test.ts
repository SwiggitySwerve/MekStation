/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  composeFrames,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { selectedShells } from '../gallery/cutsShell';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { pairedRetractedTransfer } from '../gallery/retractedTransfer';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { replaceSwordPod } from '../gallery/swordForearm';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { StockGapKind } from '../weaponSizeCheck';
import { readHeldPrint } from './galleryHeldTool.test-support';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { expectListedGaps, listedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'firestarter-fs9-o',
  carrierId = 'firestarter-fs9-or',
  donorId = 'firestarter-fs9-oe';
const instance = 'mount:recovered:sword:Left Arm@4,5,6';

itWithModels(
  'fits the real OE fist and sword at the OR elbow and rejects a displaced registration pin',
  async () => {
    const {
      job: { body },
    } = exactGalleryPrint(reference);
    const carrier = await readHeldPrint(reference, carrierId),
      donor = await readHeldPrint(reference, donorId);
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
        swordPod,
      } = pair![level];
      expect(held).toMatchObject({
        modelId: carrierId,
        owner: S.LEFT_HAND,
        equipmentId: 'sword',
        instanceId: instance,
        grip: { ...composeFrames(sourceToFit, original.grip), scale: 1 },
      });
      expect(original.modelId).toBe(donorId);
      expect(sourceToFit.scale).toBeCloseTo(1.27, 1);
      expect(held.grip.up[2]).toBeCloseTo(0.855, 2);
      expect(held.grip.forward[1]).toBeCloseTo(-0.91, 2);
      expect(clearance).toBeGreaterThan(8);
      expect(new Set(supportShells).size).toBe(14);
      expect(supportShells).not.toContain(original.shell);
      const source = stripMesh(donor[level], G.Upper),
        bare = stripMesh(original.body, G.Upper),
        edit = new StripEdits(bare);
      const parts = supportShells.map(
        (i) => witnessedShell(bare, shellWitness(source.shells[i]))!,
      );
      expect(edit.remove(parts.flatMap((p) => p.triangles))).toBe(true);
      expect(
        surfaceDigest(
          transformByFrame(edit.removed(original.body), sourceToFit),
        ),
      ).toBe(surfaceDigest(supports));
      expect(surfaceDigest(held.tool)).toBe(
        surfaceDigest(transformByFrame(original.tool, sourceToFit)),
      );
      expect(stripMesh(held.body, G.Upper).shells).toHaveLength(
        stripMesh(carrier[level], G.Upper).shells.length - 7 + 14,
      );
      const stripped = stripGalleryWeapons(
        carrier[level],
        carrier.geometry,
        carrier.roster.loadout,
      ).surfaces;
      const fitted = replaceSwordPod(stripped, swordPod!, supports, held.tool);
      expect(fitted).toBeDefined();
      expect(
        replaceSwordPod(
          stripped,
          { ...swordPod!, pins: swordPod!.pins.slice(1) },
          supports,
          held.tool,
        ),
      ).toBeUndefined();
      expect(
        replaceSwordPod(carrier[level], swordPod!, supports, held.tool),
      ).toBeUndefined();
    }
    const arm = stripMesh(carrier.board, G.Upper),
      edit = new StripEdits(arm);
    // The middle pin is an independent witness, outside both frame anchors.
    expect(edit.remove(arm.shells[26].triangles)).toBe(true);
    const shifted = transformByFrame(edit.removed(carrier.board), {
      ...IDENTITY_FRAME,
      origin: [0, 1.3, 0],
    });
    expect(
      pairedRetractedTransfer(
        { ...carrier, board: [...edit.apply(carrier.board), ...shifted] },
        donor,
        body,
      ),
    ).toBeUndefined();
    const ou = await readHeldPrint(reference, 'firestarter-fs9-ou');
    expect(pairedRetractedTransfer(carrier, ou, body)).toBeUndefined();
  },
  90000,
);

itWithModels(
  'preserves both OR laser seats and transfers only the OE blade with its own loss chain',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(reference);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record.stockId).toBe(carrierId);
    expect(record.checks).toMatchObject({
      paired: 5,
      requested: 5,
      removals: true,
      geometry: false,
    });
    // Only the OU keeps its sword back. The other gaps are guns.
    expect(
      listedGaps(record)
        .filter((gap) => gap.kind === StockGapKind.Withheld)
        .map((gap) => gap.variant),
    ).toEqual(['firestarter-fs9-ou']);
    const transferred = record.variants.filter((v) => v.rail);
    expect(transferred.map((v) => v.stockId)).toEqual([donorId]);
    expect(transferred[0]).toMatchObject({
      heldTool: instance,
      clear: true,
    });
    verifyGalleryResult(job, JSON.parse(JSON.stringify(result)), false);
    const carrier = await readHeldPrint(reference, carrierId),
      donor = await readHeldPrint(reference, donorId);
    expect(transferred[0].warnings).toEqual(
      donor.roster.warnings.filter((w) => w !== 'missing-style:' + instance),
    );
    const pair = pairedRetractedTransfer(carrier, donor, job.body)!;
    for (const level of LEVELS) {
      const native = record.levels[level].table;
      expect(native.sections).not.toContain(S.LEFT_HAND);
      expect(
        native.hardpoints.filter((h) => h.location === 'Left Arm'),
      ).toHaveLength(2);
      const proof = transferred[0].rail![level];
      expect(proof.armSeat?.section).toBe(S.LEFT_FOREARM);
      expect(proof.continuousGap).toBeGreaterThan(2);
      expect(proof.lostWith).toEqual([
        S.LEFT_HAND,
        S.LEFT_FOREARM,
        S.LEFT_UPPER_ARM,
        S.LEFT_SHOULDER,
        S.LEFT_TORSO,
      ]);
      expect(
        proof.sectionCuts.filter((c) => c.section === S.LEFT_TORSO),
      ).toHaveLength(2);
      const { swordPod, supports, held } = pair[level];
      const stripped = stripGalleryWeapons(
        carrier[level],
        carrier.geometry,
        carrier.roster.loadout,
      ).surfaces;
      const fitted = replaceSwordPod(stripped, swordPod!, supports, held.tool)!;
      expect(surfaceDigest(fitted)).toBe(proof.bodyHash);
      const mesh = stripMesh(fitted, G.Upper),
        blade = meshTree(held.tool);
      for (const [i, part] of [...proof.lostWith, S.RIGHT_TORSO].entries()) {
        const gone = sectionSubtree(part, native.configuration);
        const damage = segmentBodySurfaces(fitted, gone, proof.sectionCuts);
        if (i < 4) {
          const cut = proof.sectionCuts.find((c) => c.section === part)!;
          expect(selectedShells(fitted, mesh, cut)).toHaveLength(
            [12, 2, 4, 2][i],
          );
        }
        expect(crosses(blade, meshTree(damage.surfaces))).toBe(
          part === S.RIGHT_TORSO,
        );
        expect(
          countOpenSeams(
            fitted,
            damage.surfaces,
            proof.sectionCuts.filter((c) => gone.includes(c.section)),
          ),
        ).toBe(0);
        const rear = stripMesh(damage.surfaces, G.Upper).shells.filter(
          (s) => s.lo[1] < -10 && s.hi[0] < 0,
        );
        expect(rear).toHaveLength(part === S.LEFT_TORSO ? 0 : 1);
      }
      const moved = JSON.parse(JSON.stringify(result));
      const wrong = moved.record.variants.find(
        (v: { stockId: string }) => v.stockId === donorId,
      );
      wrong.rail[level].source.sourceToFit.origin[1] += 0.5;
      expect(() => verifyGalleryResult(job, moved, false)).toThrow(
        'Wrong gallery tool for ' + reference + ' ' + level,
      );
    }
    await expectListedGaps(record);
  },
  240000,
);
