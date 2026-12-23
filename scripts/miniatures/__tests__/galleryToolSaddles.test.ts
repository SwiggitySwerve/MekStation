/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { stripMesh } from '../gallery/stripMesh';
import { fragmentTree } from '../gallery/stripShellGeometry';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 65;
const SIZING = { tonnage: TONNAGE };
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
const id = 'dig-lord-rcl-4-miningmech';

itWithModels(
  'keeps the Dig Lord custom guns off the drill and cutter without granting either tool a style',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record: r } = await prepareBody(job, recipes, directory, false);
    expect(r.modelId).toBe('dig-lord-standard');
    expect(r.selection.identified).toBe(false);
    expect(r.approved).toBe(false);
    expect(r.checks).toMatchObject({
      geometry: false,
      sections: true,
      custom: true,
      registration: true,
      paired: 0,
      requested: 6,
    });
    expect(r.variants.map((v) => v.clear)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    const drill = 'missing-style:mount:recovered:mining-drill:Left Arm@3,4,5,6';
    const cutter =
      'missing-style:mount:recovered:rock-cutter:Right Arm@3,4,5,6,7';
    expect(r.variants.map((v) => v.warnings)).toEqual([
      [drill, cutter],
      [drill, cutter],
      [drill],
      ['missing-style:mount:recovered:mediumvibroblade:Right Arm@7,8'],
    ]);
    const collisions: string[] = [],
      strays: string[] = [];
    for (const level of LEVELS) {
      const original = readGalleryLevel(job.asset, level, directory),
        mesh = stripMesh(original, G.Upper);
      const l = r.levels[level],
        cuts = l.table.sectionCuts!;
      expect(l.removals).toEqual([]);
      expect(l.customIssues).toEqual([]);
      expect(l.probeIssues).toEqual([]);
      for (const [side, location, forearm, arm, torso] of [
        [-1, L.LEFT_ARM, S.LEFT_FOREARM, S.LEFT_UPPER_ARM, S.LEFT_TORSO],
        [1, L.RIGHT_ARM, S.RIGHT_FOREARM, S.RIGHT_UPPER_ARM, S.RIGHT_TORSO],
      ] as const) {
        const seat = l.table.hardpoints.find((s) => s.location === location)!;
        const gun = l.customLoadout.find((m) => m.location === location)!;
        const hardware = seatHardware(
          seat,
          [weaponModuleStyle(gun)!],
          level,
          SIZING,
        );
        const mounted = meshTree([
          ...hardware.supports,
          ...hardware.weapons.flat(),
        ]);
        // Fixed witness volumes on this print cover the disk, chain and teeth,
        // including the portion of the cutter that passes in front of the ribs.
        const beyond = (x: number, y: number) =>
          side * x > 0 && side * x * 0.5 + y * Math.sqrt(0.75) > 16.8;
        const triangles = mesh.shells
          .flatMap((s) => s.triangles)
          .filter((t) =>
            [0, 1, 2].some((i) => {
              const k = 3 * mesh.indices[3 * t + i];
              return beyond(mesh.positions[k], mesh.positions[k + 1]);
            }),
          );
        expect(triangles.length).toBeGreaterThan(500);
        if (crosses(mounted, fragmentTree(mesh, [{ triangles }])))
          collisions.push(level + '/' + location);
        expect(
          crosses(
            mounted,
            meshTree(original.filter((s) => s.group === G.Upper)),
          ),
        ).toBe(true);
        const otherTool = (body: typeof original) => {
          const vertices = new Set<string>();
          for (const s of body)
            if (s.group === G.Upper) {
              const p = s.positions;
              for (const j of s.indices) {
                const i = j * 3;
                if (beyond(-p[i], p[i + 1]))
                  vertices.add([p[i], p[i + 1], p[i + 2]].join('/'));
              }
            }
          return vertices;
        };
        const intact = otherTool(original);
        expect(intact.size).toBeGreaterThan(200);
        for (const section of [forearm, arm, torso]) {
          const omitted = sectionSubtree(section, C.BIPED);
          const removing = cuts.filter((c) => omitted.includes(c.section));
          const { surfaces } = segmentBodySurfaces(original, omitted, removing);
          expect(countOpenSeams(original, surfaces, removing)).toBe(0);
          const upper = surfaces.filter((s) => s.group === G.Upper);
          // The tiny loose fragments in this print are all inside the
          // right arm. No new fragment may split away on either side.
          const pieces = stripMesh(upper, G.Upper).shells;
          expect(pieces.length).toBe(
            side === 1 && section !== forearm ? 1 : mesh.shells.length,
          );
          // Clipping may subdivide triangles outside the bounded region.
          // Every original vertex on the other tool must still be present.
          const remaining = otherTool(upper);
          expect([...intact].filter((v) => !remaining.has(v))).toEqual([]);
          if (
            upper.some(({ positions: p }) =>
              p.some((x, i) => i % 3 === 0 && beyond(x, p[i + 1])),
            )
          )
            strays.push(level + '/' + section);
          expect(crosses(mounted, meshTree(upper))).toBe(
            !omitted.includes(seat.section),
          );
        }
      }
    }
    expect(collisions).toEqual([]);
    expect(strays).toEqual([]);
  },
  90000,
);
