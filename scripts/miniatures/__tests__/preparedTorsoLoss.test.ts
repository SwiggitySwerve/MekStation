/**
 * Side-torso loss on every released Panther. The game cuts the original print,
 * which a player sees by default, and each weapon mount with the same planes.
 * An unbounded plane is capped by matching outline points exactly. Where two
 * faces compute one point with different last digits, the cutter drops the whole
 * outline, so the torso stays open and its hollow inside shows. That is a fault
 * of the cutter. The Panther's planes sit where no such mismatch occurs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { countOpenSeams } from '../gallery/verifySeams';
import { LEVELS } from '../mounts/geometry';
import { loosePieces, newGaps } from './headLoss.test-support';
import { releasedModels } from './preparedBody.test-support';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.setTimeout(300_000);

const BODY = 'panther-alley-cat-1';

describeWithModels('side-torso loss on the released Panthers', () => {
  const table = PREPARED_HARDPOINTS.table(BODY)!;
  const cuts = table.sectionCuts!;
  const models = releasedModels(BODY);

  it.each([
    ['the left torso', [S.LEFT_TORSO]],
    ['the right torso', [S.RIGHT_TORSO]],
    ['both side torsos', [S.LEFT_TORSO, S.RIGHT_TORSO]],
  ] as const)('closes the hull on every model with %s lost', (_, roots) => {
    const lost = roots.flatMap((r) => sectionSubtree(r, table.configuration));
    const faults: string[] = [];
    for (const model of models)
      for (const level of LEVELS) {
        const body = model.mesh(level);
        const { surfaces } = segmentBodySurfaces(body, lost, cuts);
        const open = countOpenSeams(
          body,
          surfaces,
          cuts.filter((c) => lost.includes(c.section)),
        );
        const gaps = newGaps(body, surfaces, G.Upper).length;
        if (open || gaps)
          faults.push(`${model.name} ${level}: open ${open}, gaps ${gaps}`);
      }
    expect(models.length).toBeGreaterThan(1);
    expect(faults).toEqual([]);
  });

  it('leaves no loose piece on any model', () => {
    const faults: string[] = [];
    for (const model of models)
      for (const level of LEVELS) {
        const body = model.mesh(level);
        const before = loosePieces(body, G.Upper);
        for (const root of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
          const lost = sectionSubtree(root, table.configuration);
          const { surfaces } = segmentBodySurfaces(body, lost, cuts);
          for (const piece of loosePieces(surfaces, G.Upper))
            if (!before.has(piece))
              faults.push(`${model.name} ${level} ${root}: ${piece}`);
        }
      }
    expect(faults).toEqual([]);
  });
});
