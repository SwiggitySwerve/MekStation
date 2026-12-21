/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  IDENTITY_FRAME,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { selectsExactly } from '../gallery/cutsShell';
import { pairedHeldTool } from '../gallery/heldTool';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'uraeus-uae-7r',
  instanceId = 'mount:recovered:mediumvibroblade:Left Arm@4,5';

itWithModels(
  'binds the untransformed Uraeus blade to its measured left wrist rail at both detail levels',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const prepared = await prepareBody(job, recipes, directory, false);
    const { record } = prepared;
    expect(record.alignment.filter((a) => a.instanceId === instanceId)).toEqual(
      LEVELS.map((level) =>
        expect.objectContaining({
          level,
          seat: S.LEFT_FOREARM,
          source: 'Measured wrist rail',
        }),
      ),
    );
    verifyGalleryResult(job, prepared, false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      geometry: true,
      paired: 4,
      requested: 4,
    });
    expect(record.variants).toEqual([
      expect.objectContaining({
        clear: true,
        heldTool: instanceId,
        warnings: [],
      }),
    ]);
    for (const level of LEVELS) {
      const fit = record.levels[level],
        tool = fit.heldTool!;
      expect(fit.stockPlacements).toHaveLength(3);
      expect(fit.stockPieces).toEqual([
        expect.objectContaining({ section: S.RIGHT_FOREARM }),
      ]);
      expect(tool).toMatchObject({
        level,
        instanceId,
        owner: S.LEFT_FOREARM,
        location: L.LEFT_ARM,
        equipmentId: 'mediumvibroblade',
        inputHash: job.asset[level].sha256,
      });
      expect(frameErrors(tool.grip)).toEqual([]);
      expect(tool.grip.scale).toBe(1);
      expect(tool.continuousGap).toBeGreaterThan(0);
      expect(tool.sourceToFit).toBeUndefined();
      expect(tool.adjustment).toBeUndefined();
      expect(tool.lostWith).toContain(S.LEFT_FOREARM);
      expect(tool.lostWith).toContain(S.LEFT_UPPER_ARM);
      expect(tool.lostWith).toContain(S.LEFT_TORSO);
      expect(tool.lostWith).not.toContain(S.LEFT_HAND);
      expect(tool.stockHash).not.toEqual(tool.emptyHash);
      for (const edit of [
        { owner: S.LEFT_HAND },
        { owner: S.RIGHT_FOREARM, location: L.RIGHT_ARM },
        { location: L.RIGHT_ARM },
        { lostWith: [...tool.lostWith, S.LEFT_HAND] },
        {
          originalSurfaceHash: tool.emptyHash,
          sourceToFit: { ...IDENTITY_FRAME, forward: [-1, 0, 0] },
          adjustment: Math.PI / 2,
        },
      ]) {
        const altered = {
          ...record,
          levels: {
            ...record.levels,
            [level]: { ...fit, heldTool: { ...tool, ...edit } },
          },
        };
        expect(() =>
          verifyGalleryResult(job, { ...prepared, record: altered }, false),
        ).toThrow('Wrong gallery tool');
      }
    }
  },
  160000,
);

itWithModels(
  'recovers only the artist blade, with the original support and no hand ownership',
  async () => {
    const input = await readHeldPrint(id, id);
    const pair = pairedHeldTool(input);
    expect(pair).toBeDefined();
    const p = await galleryPrintFixture(id)();
    for (const level of LEVELS) {
      const raw = input[level],
        m = stripMesh(raw, G.Upper),
        blade = m.shells[20];
      expect(blade.triangles).toHaveLength(158);
      expect(new ShellContacts(m).neighbors(blade.id)).toEqual([18, 19]);
      const edit = new StripEdits(m);
      expect(edit.remove(blade.triangles)).toBe(true);
      const held = pair![level];
      expect(held.shell).toBe(blade.id);
      expect(surfaceDigest(held.body)).toBe(surfaceDigest(edit.apply(raw)));
      expect(surfaceDigest(held.tool)).toBe(surfaceDigest(edit.removed(raw)));
      expect(
        Object.fromEntries(
          held.tool.map((s) => [s.material, s.indices.length / 3]),
        ),
      ).toEqual({ armor: 73, trim: 51, frame: 34 });
      expect(held.grip.forward[1]).toBeGreaterThan(0.85);
      expect(held.grip.forward[2]).toBeLessThan(-0.25);
      expect(held.grip.up[2]).toBeGreaterThan(0.7);
      expect(held.grip.origin[1]).toBeCloseTo(-9.1, 1);
      const view = p[level],
        body = view.strip.surfaces,
        cuts = view.cutPlan!.refined;
      const mesh = stripMesh(body, G.Upper),
        tool = meshTree(held.tool);
      const lost = [
        S.LEFT_HAND,
        S.LEFT_FOREARM,
        S.LEFT_UPPER_ARM,
        S.LEFT_SHOULDER,
      ];
      const groups = [
        [6, 7, 8, 9, 10, 11, 12, 13, 14],
        [5, 17, 18],
        [3],
        [2, 4],
      ];
      let removed = 0;
      for (const [i, section] of lost.entries()) {
        const parts = groups[i].map((n) => mesh.shells[n]);
        const cut = cuts.find((c) => c.section === section)!;
        expect(selectsExactly(body, mesh, cut, parts)).toBe(true);
        removed += parts.reduce((sum, s) => sum + s.triangles.length, 0);
        const omitted = sectionSubtree(section, p.geometry.configuration);
        const damage = segmentBodySurfaces(body, omitted, cuts);
        expect(damage.removedTriangles).toBe(removed);
        expect(
          countOpenSeams(
            body,
            damage.surfaces,
            cuts.filter((c) => omitted.includes(c.section)),
          ),
        ).toBe(0);
        expect(crosses(tool, meshTree(damage.surfaces))).toBe(
          section === S.LEFT_HAND,
        );
      }
      for (const section of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
        const damage = segmentBodySurfaces(
          body,
          sectionSubtree(section, p.geometry.configuration),
          cuts,
        );
        expect(crosses(tool, meshTree(damage.surfaces))).toBe(
          section === S.RIGHT_TORSO,
        );
      }
    }
  },
  100000,
);

itWithModels(
  'withholds a single-level or unsupported rail, a crossed arm and an unlabelled print',
  async () => {
    const input = await readHeldPrint(id, id);
    expect(pairedHeldTool(input)).toBeDefined();
    const loadout = input.roster.loadout.map((m) =>
      m.instanceId === instanceId ? { ...m, location: L.RIGHT_ARM } : m,
    );
    expect(
      pairedHeldTool({ ...input, roster: { ...input.roster, loadout } }),
    ).toBeUndefined();
    expect(
      pairedHeldTool({
        ...input,
        asset: { ...input.asset, designId: undefined },
      }),
    ).toBeUndefined();
    expect(
      pairedHeldTool({
        ...input,
        geometry: {
          ...input.geometry,
          sections: input.geometry.sections.filter((s) => s !== S.LEFT_FOREARM),
        },
      }),
    ).toBeUndefined();
    for (const level of LEVELS) {
      const raw = input[level],
        m = stripMesh(raw, G.Upper);
      for (const shell of [19, 20]) {
        const edits = new StripEdits(m);
        expect(edits.remove(m.shells[shell].triangles)).toBe(true);
        const loose = transformByFrame(edits.removed(raw), {
          ...IDENTITY_FRAME,
          origin: [-3, 0, 0],
        });
        const changed = [...edits.apply(raw), ...loose];
        expect(pairedHeldTool({ ...input, [level]: changed })).toBeUndefined();
      }
    }
  },
  60000,
);
