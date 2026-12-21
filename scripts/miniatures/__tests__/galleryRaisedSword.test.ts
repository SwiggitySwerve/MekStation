/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { isForbiddenPieceMaterial } from '@/components/gameplay/miniatureAssets/pieceLibrary';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { selectedShells } from '../gallery/cutsShell';
import { heldAssembly } from '../gallery/heldAssembly';
import { pairedHeldTool } from '../gallery/heldTool';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellTree } from '../gallery/stripShellGeometry';
import { continuousToolClearance } from '../gallery/toolClearance';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const base = 'firestarter-fs9-o';
itWithModels(
  'withholds the OU sword when its separate blade carries cockpit paint forbidden in MKPL',
  async () => {
    const source = await readHeldPrint(base, 'firestarter-fs9-ou');
    for (const level of LEVELS) {
      const mesh = stripMesh(source[level], G.Upper);
      const blade = mesh.shells[18],
        head = mesh.shells[0];
      const studio = level === 'studio';
      expect(blade.lo[1]).toBeGreaterThan(15);
      expect(head.hi[1]).toBeLessThan(6);
      expect(
        head.triangles.filter((t) => mesh.materialByTriangle[t] === M.Eye),
      ).toHaveLength(studio ? 184 : 53);
      expect(
        blade.triangles.filter((t) => mesh.materialByTriangle[t] === M.Eye),
      ).toHaveLength(studio ? 29 : 24);
      expect(
        blade.triangles.filter((t) =>
          isForbiddenPieceMaterial(mesh.materialByTriangle[t], level),
        ),
      ).toHaveLength(studio ? 72 : 54);
      expect(new StripEdits(mesh).remove(blade.triangles)).toBe(false);
    }
    expect(source.roster.warnings).toContain(
      'missing-style:mount:recovered:sword:Right Arm@4,5,6',
    );
    expect(pairedHeldTool(source)).toBeUndefined();
  },
  30000,
);

const id = 'firestarter-fs9-oe';
const selected = galleryPrintFixture(base, undefined, id);
itWithModels(
  'the OE rear plate leaves whole with the left torso, never with just the arm',
  async () => {
    const print = await selected();
    for (const level of LEVELS) {
      const { strip, cutPlan } = print[level];
      const body = strip.surfaces,
        cuts = cutPlan!.refined;
      const mesh = stripMesh(body, G.Upper),
        plate = mesh.shells[3];
      expect(plate.triangles).toHaveLength(level === 'studio' ? 2250 : 936);
      const panel = cuts.filter(
        (c) =>
          c.section === S.LEFT_TORSO && c.mode === SectionCutMode.REMOVE_SHELLS,
      );
      expect(panel).toHaveLength(1);
      expect(selectedShells(body, mesh, panel[0]).map((s) => s.id)).toEqual([
        plate.id,
      ]);
      const after = (root: S) =>
        stripMesh(
          segmentBodySurfaces(
            body,
            sectionSubtree(root, print.geometry.configuration),
            cuts,
          ).surfaces,
          G.Upper,
        );
      const rear = (root: S) =>
        after(root).shells.filter((s) => s.lo[1] < -9 && s.hi[0] < 0);
      expect(rear(S.LEFT_SHOULDER).map((s) => s.triangles.length)).toEqual([
        plate.triangles.length,
      ]);
      expect(rear(S.LEFT_TORSO)).toHaveLength(0);
    }
  },
  90000,
);
itWithModels(
  'separates the native OE sword and all twelve hand pieces without changing the artist pose',
  async () => {
    const source = await readHeldPrint(base, id);
    const print = await selected();
    const chain = [
      S.LEFT_HAND,
      S.LEFT_FOREARM,
      S.LEFT_UPPER_ARM,
      S.LEFT_SHOULDER,
      S.LEFT_TORSO,
    ];
    const instanceId = 'mount:recovered:sword:Left Arm@4,5,6';
    expect(
      print.stock.filter((s) => s.roster.heldTool).map((s) => s.id),
    ).toEqual([id]);
    for (const level of LEVELS) {
      const { heldTool: held, cutPlan, strip } = print[level];
      expect(held).toMatchObject({
        modelId: id,
        level,
        location: L.LEFT_ARM,
        owner: S.LEFT_HAND,
        equipmentId: 'sword',
        instanceId,
        inputHash: source.asset[level].sha256,
        sourceHash: source.asset.sourceHash,
        shell: 20,
      });
      const { tool, body, grip } = held!;
      const raw = source[level],
        mesh = stripMesh(raw, G.Upper),
        studio = level === 'studio';
      const sword = mesh.shells[20];
      expect(sword.triangles).toHaveLength(studio ? 744 : 182);
      const edit = new StripEdits(mesh);
      expect(edit.remove(sword.triangles)).toBe(true);
      expect(surfaceDigest(tool)).toBe(surfaceDigest(edit.removed(raw)));
      expect(surfaceDigest(body)).toBe(surfaceDigest(edit.apply(raw)));
      expect(held!.sourceToFit).toBeUndefined();
      expect(held!.adjustment).toBeUndefined();
      expect(frameErrors(grip)).toEqual([]);
      expect(grip.scale).toBe(1);
      expect(grip.up[0]).toBeCloseTo(-0.516, 2);
      expect(grip.up[1]).toBeCloseTo(-0.391, 2);
      expect(grip.up[2]).toBeCloseTo(0.762, 2);
      expect(grip.origin[0]).toBeCloseTo(studio ? -8.606 : -8.527, 2);
      expect(grip.origin[1]).toBeCloseTo(studio ? 17.808 : 17.875, 2);
      expect(grip.origin[2]).toBeCloseTo(studio ? 29.268 : 29.239, 2);
      expect(continuousToolClearance(body, tool)).toBeGreaterThan(5);
      const carrier = strip.surfaces,
        cuts = cutPlan!.refined,
        tree = meshTree(tool),
        bare = stripMesh(carrier, G.Upper);
      expect(crosses(tree, shellTree(mesh, studio ? 43 : 36))).toBe(true);
      const assembly = heldAssembly(
        held!,
        {
          version: 1,
          source: ChassisSource.GALLERY_CANDIDATE,
          chassisId: id,
          configuration: print.geometry.configuration,
          sections: print.geometry.sections,
          sectionCuts: cuts,
          joints: [],
          hardpoints: [],
        },
        carrier,
      );
      expect(new Set(assembly.lostWith)).toEqual(new Set(chain));
      expect(surfaceDigest(assembly.mesh)).toBe(surfaceDigest(tool));
      for (const [i, part] of chain.entries()) {
        const gone = sectionSubtree(part, print.geometry.configuration);
        const damage = segmentBodySurfaces(carrier, gone, cuts);
        if (i < 4) {
          const cut = cuts.find((c) => c.section === part)!;
          expect(selectedShells(carrier, bare, cut)).toHaveLength(
            [12, 2, 4, 2][i],
          );
        }
        expect(crosses(tree, meshTree(damage.surfaces))).toBe(false);
        expect(assembly.attach(damage.surfaces, gone)).toBe(damage.surfaces);
        expect(
          countOpenSeams(
            carrier,
            damage.surfaces,
            cuts.filter((c) => gone.includes(c.section)),
          ),
        ).toBe(0);
      }
      const opposite = sectionSubtree(
        S.RIGHT_TORSO,
        print.geometry.configuration,
      );
      expect(
        crosses(
          tree,
          meshTree(segmentBodySurfaces(carrier, opposite, cuts).surfaces),
        ),
      ).toBe(true);
    }
    expect(
      pairedHeldTool({ ...source, asset: { ...source.asset, designId: base } }),
    ).toBeUndefined();
    expect(
      pairedHeldTool({
        ...source,
        geometry: { ...source.geometry, sections: [S.LEFT_HAND, S.RIGHT_HAND] },
        roster: {
          ...source.roster,
          loadout: source.roster.loadout.map((m) =>
            m.equipmentId === 'sword' ? { ...m, location: L.RIGHT_ARM } : m,
          ),
        },
      }),
    ).toBeUndefined();
  },
  120000,
);
