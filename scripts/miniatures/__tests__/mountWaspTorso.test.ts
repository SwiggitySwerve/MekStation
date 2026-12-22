/**
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMountManifest } from '@/components/gameplay/miniatureAssets/pack';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  resolveOmittedSections,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { readGalleryLevel } from '../gallery/inputs';
import { countOpenSeams } from '../gallery/verifySeams';

itWithModels.each(LEVELS)(
  'closes both Wasp side-torso cuts after the connected arm leaves at %s detail',
  (level) => {
    const base = 'wasp-wsp-1l';
    const manifest = JSON.parse(
      readFileSync('public/miniature-mounts/manifest.json', 'utf8'),
    ) as IMountManifest;
    const asset = manifest.models.find((m) => m.mountTrial?.stockId === base)!;
    const body = readGalleryLevel(asset, level, 'public/miniature-mounts');
    const table = PREPARED_HARDPOINTS.table(base)!;
    const retained = (surfaces: readonly IMiniatureSurface[]) =>
      surfaceDigest(
        surfaces.filter((s) => s.group === G.Lower || s.material === M.Eye),
      );
    const intact = retained(body);
    const sides = [S.LEFT_TORSO, S.RIGHT_TORSO];
    const open = [...sides.map((side) => [side]), sides].map((roots) => {
      const omitted = resolveOmittedSections(roots, table.configuration);
      const cuts = table.sectionCuts!.filter((c) =>
        omitted.includes(c.section),
      );
      const damaged = segmentBodySurfaces(body, omitted, cuts);
      expect(damaged.removedTriangles).toBeGreaterThan(0);
      expect(damaged.capTriangles).toBeGreaterThan(0);
      expect(retained(damaged.surfaces)).toBe(intact);
      // The old cuts capped small details while leaving the main hull open.
      return countOpenSeams(body, damaged.surfaces, cuts);
    });
    expect(open).toEqual([0, 0, 0]);
  },
);
