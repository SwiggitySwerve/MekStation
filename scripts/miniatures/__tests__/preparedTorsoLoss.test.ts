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
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { newlyLoose } from '../gallery/loosePieces';
import { loseSections } from '../gallery/sectionLoss';
import { countOpenSeams } from '../gallery/verifySeams';
import { LEVELS } from '../mounts/geometry';
import { newGaps, UPPER_HULL } from './headLoss.test-support';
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
    const faults: string[] = [];
    for (const model of models)
      for (const level of LEVELS) {
        const body = model.mesh(level);
        const { after, selected } = loseSections(
          body,
          roots,
          cuts,
          table.configuration,
        );
        const open = countOpenSeams(body, after, selected);
        const gaps = newGaps(body, after, G.Upper).length;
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
        const newly = newlyLoose(body, UPPER_HULL);
        for (const root of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
          const { after } = loseSections(
            body,
            [root],
            cuts,
            table.configuration,
          );
          for (const piece of newly(after))
            faults.push(`${model.name} ${level} ${root}: ${piece}`);
        }
      }
    expect(faults).toEqual([]);
  });
});
