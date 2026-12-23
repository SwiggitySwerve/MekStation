/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  omittedSectionsForLocations,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { supported } from '../gallery/stripCandidates';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from '../gallery/stripMesh';
import { handTalon } from '../gallery/stripTalon';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 70;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function triangle(mesh: IStripMesh, i: number) {
  return [
    mesh.materialByTriangle[i],
    ...[0, 1, 2].flatMap((j) => {
      const start = mesh.indices[3 * i + j] * 3;
      return [...mesh.positions.slice(start, start + 3)];
    }),
  ].join(',');
}

for (const [level, tips] of [
  [MountLevel.Studio, [59, 62, 65]],
  [MountLevel.Board, [51, 54, 57]],
] as const) {
  itWithModels(
    'keeps all three original Comminus claws until the hand is lost on ' +
      level,
    async () => {
      const id = 'deva-c-dva-oc-comminus';
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['deva-c-dva-o-invictus']);
      const asset = job.body.models.find((m) => m.designId === id)!;
      const body = { ...job.body, models: [asset], variantIds: [id] };
      const source = await readGalleryRoster(id, C.BIPED);
      const choice = selectGalleryPrint(
        { asset, body },
        recipes.map((r) =>
          r.referenceId === body.referenceId ? { ...r, default: asset.id } : r,
        ),
        new Map([[id, source]]),
        directory,
      );
      const input = choice[level];
      const original = stripMesh(input.original, G.Upper);
      const fingers = tips.map((n) =>
        original.shells[n].triangles.map((t) => triangle(original, t)),
      );
      const all = fingers.map((keys) => keys.length);
      const counts = (surfaces: readonly IMiniatureSurface[]) => {
        const mesh = stripMesh(surfaces, G.Upper);
        const keys = new Set(
          mesh.materialByTriangle.map((_, i) => triangle(mesh, i)),
        );
        return fingers.map(
          (shell) => shell.filter((key) => keys.has(key)).length,
        );
      };
      expect(counts(input.strip.surfaces)).toEqual(all);
      expect(input.strip.warnings).toContain(
        'strip-unresolved:Left Arm:front:0/3',
      );
      expect(input.paired.some((r) => r.location === L.LEFT_ARM)).toBe(false);
      expect(
        input.paired.filter((r) => r.location === L.RIGHT_ARM),
      ).toHaveLength(1);
      // A lone curved component does not prove an articulated claw.
      const tip = original.shells[tips[2]];
      const protect = (
        mesh: IStripMesh,
        sections = choice.geometry.sections,
      ) => {
        const part = mesh.shells.find((s) => s.hi[1] === tip.hi[1])!;
        const projection = supported(
          mesh,
          {
            kind: 'shell',
            shell: part.id,
            lo: part.lo,
            hi: part.hi,
          },
          1,
          galleryBounds(input.original).height,
        )!;
        return handTalon(
          mesh,
          { ...choice.geometry, sections },
          projection,
          L.LEFT_ARM,
        );
      };
      expect(protect(original)).toBe(true);
      expect(
        protect(
          original,
          choice.geometry.sections.filter((s) => s !== S.LEFT_HAND),
        ),
      ).toBe(false);
      const sibling = new StripEdits(original);
      expect(sibling.remove(original.shells[tips[1]].triangles)).toBe(true);
      expect(protect(stripMesh(sibling.apply(input.original), G.Upper))).toBe(
        false,
      );
      const loadout = choice.stock[0].roster.loadout;
      const { record } = await measureLevel(
        {
          asset,
          body,
          geometry: choice.geometry,
          views: false,
          loadouts: [loadout],
          stockId: id,
        },
        level,
        input,
      );
      expect(record.surfaceHash).toBe(surfaceDigest(input.strip.surfaces));
      const base = {
        tonnage: TONNAGE,
        assetId: id,
        bodySurfaces: input.strip.surfaces,
        table: record.table,
        level,
      };
      for (const equipment of [loadout, record.customLoadout]) {
        const assemble = (omittedSections: readonly S[]) =>
          assembleCustomMount({ ...base, loadout: equipment, omittedSections });
        expect(counts(assemble([]).surfaces)).toEqual(all);
        expect(
          counts(
            assemble(omittedSectionsForLocations([L.RIGHT_ARM], C.BIPED))
              .surfaces,
          ),
        ).toEqual(all);
        for (const loss of [
          [S.LEFT_HAND],
          ...[L.LEFT_ARM, L.LEFT_TORSO].map((l) =>
            omittedSectionsForLocations([l], C.BIPED),
          ),
        ]) {
          const damaged = assemble(loss);
          expect(counts(damaged.surfaces)).toEqual([0, 0, 0]);
          expect(
            damaged.placements.some((p) => p.section === S.RIGHT_UPPER_ARM),
          ).toBe(true);
        }
      }
    },
    45000,
  );
}
