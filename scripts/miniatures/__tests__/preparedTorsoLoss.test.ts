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

  const single = [S.LEFT_TORSO, S.RIGHT_TORSO];

  it('covers the original print and its mounts', () => {
    expect(models.length).toBeGreaterThan(1);
  });

  // One case per mesh: decoding costs more than any check, so read it once.
  it.each(
    models.flatMap((model) =>
      LEVELS.map((level) => ({ name: model.name, level, model })),
    ),
  )('closes the hull of $name at $level level', ({ level, model }) => {
    const body = model.mesh(level);
    const newly = newlyLoose(body, UPPER_HULL);
    const faults: string[] = [];
    for (const lost of [...single.map((s) => [s]), single]) {
      const { after, selected } = loseSections(
        body,
        lost,
        cuts,
        table.configuration,
      );
      const open = countOpenSeams(body, after, selected);
      const gaps = newGaps(body, after, G.Upper).length;
      const loose = lost.length > 1 ? [] : newly(after);
      if (open || gaps || loose.length)
        faults.push(
          `${lost.join(' and ')}: open ${open}, gaps ${gaps}, loose ${loose.length}`,
        );
    }
    expect(faults).toEqual([]);
  });
});
