/**
 * On real released prints, a fitted loss is never more open than the same loss
 * with the default cuts as the game makes them, and these clean ones are
 * closed, with no loose piece, at both levels.
 */
import { readFileSync } from 'node:fs';

import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  defaultBipedSectionCuts,
  segmentBodySurfaces,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import committed from '@/components/gameplay/miniatureHierarchy/data/fittedLossCuts.json';
import {
  FITTED_LOSSES,
  fittedLossCuts,
  lossSections,
} from '@/components/gameplay/miniatureHierarchy/fittedLossCuts';
import { omittedSectionsForLocations } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { newlyLoose } from '../gallery/loosePieces';
import { LEVELS } from '../mounts/geometry';
import { gapLengths } from './headLoss.test-support';
import { releasedModels } from './preparedBody.test-support';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.setTimeout(120_000);

/** Prints whose committed losses were all judged clean. The file grows to
 * hundreds of prints, so only these are read. */
const SAMPLE = ['blackjack-bj2-o', 'mad-cat-iii-standard', 'revenant-ubm-2r3'];

describeWithModels('fitted loss cuts on released prints', () => {
  const assets = (
    JSON.parse(readFileSync('public/miniatures/manifest.json', 'utf8')) as {
      bodies: { models: IMiniatureAsset[] }[];
    }
  ).bodies.flatMap((b) => b.models);

  it.each(SAMPLE)('closes every fitted loss of %s', (id) => {
    const [print] = releasedModels(id);
    const asset = assets.find((m) => m.id === id)!;
    const boxed = Object.keys((committed as Record<string, any>)[id].cuts);
    const losses = FITTED_LOSSES.filter((loss) =>
      lossSections(loss).every((section) => boxed.includes(section)),
    );
    expect(losses.length).toBeGreaterThan(0);
    const faults: string[] = [];
    let openToday = 0;
    for (const level of LEVELS) {
      const body = print.mesh(level);
      const cuts = fittedLossCuts(asset, body)!;
      expect(cuts).toBeDefined();
      for (const loss of losses) {
        const group = loss.includes('leg') ? G.Lower : G.Upper;
        const read = (using: typeof cuts) => {
          const { surfaces, removedTriangles } = segmentBodySurfaces(
            body,
            omittedSectionsForLocations([loss]),
            using,
            { repair: true },
          );
          const open = [...gapLengths(body, surfaces, group).values()];
          return {
            surfaces,
            removedTriangles,
            open: open.reduce((sum, length) => sum + length, 0),
          };
        };
        const [fitted, today] = [
          read(cuts),
          read(defaultBipedSectionCuts(body)),
        ];
        openToday += today.open;
        const loose = newlyLoose(body, { group, longShellsOnly: true })(
          fitted.surfaces,
        ).length;
        if (
          fitted.open > 0 ||
          fitted.open > today.open ||
          loose > 0 ||
          !fitted.removedTriangles
        )
          faults.push(
            `${level} ${loss}: open ${fitted.open} (today ${today.open}), ` +
              `${loose} loose, ${fitted.removedTriangles} removed`,
          );
      }
    }
    expect(faults).toEqual([]);
    expect(openToday).toBeGreaterThan(0);
  });

  /** The head's fitted box is lower than the default one, so what the torso
   * cut leaves beside it would hang in the air once both are gone. */
  it.each([
    ['hauptmann-ha1-od', 'left_torso', 'the dish'],
    ['shootist-st-9c', 'right_torso', 'the rim of the launcher'],
    ['dark-crow-3', 'right_torso', 'the shoulder pod'],
  ])('%s without head and %s leaves nothing of %s', (id, torso) => {
    const [print] = releasedModels(id);
    const asset = assets.find((m) => m.id === id)!;
    const omitted = omittedSectionsForLocations(['head', torso]);
    for (const level of LEVELS) {
      const body = print.mesh(level);
      const { surfaces } = segmentBodySurfaces(
        body,
        omitted,
        fittedLossCuts(asset, body)!,
        { repair: true },
      );
      const loose = newlyLoose(body, { group: G.Upper, longShellsOnly: true });
      expect({ level, loose: loose(surfaces) }).toEqual({ level, loose: [] });
      expect([...gapLengths(body, surfaces, G.Upper).keys()]).toEqual([]);
    }
  });
});
