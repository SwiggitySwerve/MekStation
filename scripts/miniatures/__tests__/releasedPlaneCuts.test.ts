/**
 * Losses on released prints that the game cuts with planes without box walls.
 * The skins of these meshes meet the plane in points whose last digits differ
 * between neighboring faces. One such point once left the whole hull open.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  defaultBipedSectionCuts,
  segmentBodySurfaces,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { LEVELS } from '../mounts/geometry';
import { newGaps } from './headLoss.test-support';
import { releasedModels } from './preparedBody.test-support';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.setTimeout(120_000);

const TORSOS = [S.LEFT_TORSO, S.RIGHT_TORSO] as const;

function openLength(gaps: readonly string[]): number {
  return gaps.reduce((sum, gap) => {
    const [a, b] = gap.split('|').map((p) => p.split(',').map(Number));
    return sum + Math.hypot(...a.map((x, k) => x - b[k]));
  }, 0);
}

describeWithModels('side-torso loss on released prints', () => {
  it.each([
    'warhammer-primitive',
    'rifleman-primitive-50-t',
    'urbanmech-metro-3',
    'victor-vtr-10s',
  ])('closes the hull of %s with the default cuts', (id) => {
    const [print] = releasedModels(id);
    const faults: string[] = [];
    for (const level of LEVELS) {
      const body = print.mesh(level);
      const cuts = defaultBipedSectionCuts(body);
      for (const root of TORSOS) {
        const lost = sectionSubtree(root);
        const { surfaces } = segmentBodySurfaces(body, lost, cuts);
        const gaps = newGaps(body, surfaces, G.Upper).length;
        if (gaps) faults.push(`${level} ${root}: ${gaps}`);
      }
    }
    expect(faults).toEqual([]);
  });

  it('closes the Panther at x 4.5, where its outline has a mismatch', () => {
    // The shipped planes sit at 4.48 to avoid it. The cutter must not need that.
    const id = 'panther-alley-cat-1';
    const table = PREPARED_HARDPOINTS.table(id)!;
    const [print] = releasedModels(id);
    const faults: string[] = [];
    for (const level of LEVELS)
      for (const root of TORSOS) {
        const x = root === S.LEFT_TORSO ? -4.5 : 4.5;
        const cuts = table.sectionCuts!.map(
          (c): ISectionCut =>
            c.section === root
              ? { ...c, plane: { ...c.plane, point: [x, 0, 36] } }
              : c,
        );
        const body = print.mesh(level);
        const lost = sectionSubtree(root, table.configuration);
        const { surfaces } = segmentBodySurfaces(body, lost, cuts);
        const gaps = newGaps(body, surfaces, G.Upper).length;
        if (gaps) faults.push(`${level} ${root}: ${gaps}`);
      }
    expect(faults).toEqual([]);
  });

  it('does not take a repair that leaves more of the Notos A open', () => {
    // The print has holes at this shoulder. The repair traces one more loop
    // there, but its cap opens 6 units more than the plain cut does.
    const [print] = releasedModels('notos-a');
    const body = print.mesh('board');
    const cuts = defaultBipedSectionCuts(body);
    const { surfaces } = segmentBodySurfaces(body, [S.RIGHT_UPPER_ARM], cuts);
    const open = openLength(newGaps(body, surfaces, G.Upper));
    expect(open).toBeLessThan(24.9);
  });
});
