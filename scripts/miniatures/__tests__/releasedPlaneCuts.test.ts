/**
 * Losses on released prints that the game cuts with planes without box walls.
 * Two things once left a hull open: a point whose last digits differ between
 * neighboring faces, and a small loop that touches the outline of the hull.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { UNREPAIRED } from '@/components/gameplay/battleMiniatures/omittedParts';
import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  defaultBipedSectionCuts,
  segmentBodySurfaces,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { dropScraps } from '@/components/gameplay/miniatureHierarchy/cutScraps';
import {
  type ISectionCut,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { LEVELS } from '../mounts/geometry';
import { gapLengths, newGaps } from './headLoss.test-support';
import { releasedModels } from './preparedBody.test-support';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.setTimeout(120_000);

/** The game asks for the repair; the gallery tools do not. */
const asInGame = (
  body: readonly IMiniatureSurface[],
  lost: readonly S[],
  cuts: readonly ISectionCut[],
) => segmentBodySurfaces(body, lost, cuts, { repair: true });

const TORSOS = [S.LEFT_TORSO, S.RIGHT_TORSO] as const;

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
        const { surfaces } = asInGame(body, lost, cuts);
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
        const { surfaces } = asInGame(body, lost, cuts);
        const gaps = newGaps(body, surfaces, G.Upper).length;
        if (gaps) faults.push(`${level} ${root}: ${gaps}`);
      }
    expect(faults).toEqual([]);
  });

  it('closes the Catapult C1 at its exhaust, where a small loop meets the hull', () => {
    // Every outline point matches here. The cut is written out, because the
    // table of this body may use box walls, which never had the fault.
    const id = 'catapult-cplt-c1';
    const table = PREPARED_HARDPOINTS.table(id)!;
    const plain: ISectionCut = {
      section: S.RIGHT_TORSO,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [4.5, 0, 29], normal: [1, 0, 0] },
      bounds: { lo: [4.3, -13, 22], hi: [22, 21.5, 51] },
    };
    const cuts = table.sectionCuts!.map((c) =>
      c.section === S.RIGHT_TORSO ? plain : c,
    );
    const lost = sectionSubtree(S.RIGHT_TORSO, table.configuration);
    const faults: string[] = [];
    for (const model of releasedModels(id))
      for (const level of LEVELS) {
        const body = model.mesh(level);
        const { surfaces } = asInGame(body, lost, cuts);
        const gaps = newGaps(body, surfaces, G.Upper).length;
        if (gaps) faults.push(`${model.name} ${level}: ${gaps}`);
      }
    expect(faults).toEqual([]);
  });

  it.each([
    // The sword arm in front of the hull, beside a hull that must stay.
    ['firestarter-fs9-oe', S.LEFT_TORSO],
    // A long strip off the side of the nose, and the sword of the lost arm.
    ['hauptmann-ha1-of', S.LEFT_TORSO],
    ['mantis-mts-l', S.RIGHT_TORSO],
  ])('leaves no thin slab beside the %s', (id, root) => {
    const [print] = releasedModels(id);
    const faults: string[] = [];
    for (const level of LEVELS) {
      const body = print.mesh(level);
      const cuts = defaultBipedSectionCuts(body);
      const lost = sectionSubtree(root);
      const { surfaces } = asInGame(body, lost, cuts);
      const plain = segmentBodySurfaces(body, lost, cuts);
      const cut = cuts.find((c) => c.section === root)!;
      const again = dropScraps(surfaces, cut, plain.surfaces);
      if (surfaceDigest(again) !== surfaceDigest(surfaces)) faults.push(level);
      if (!surfaces.some((x) => x.group === G.Upper))
        faults.push(`${level} hull`);
    }
    expect(faults).toEqual([]);
  });

  it.each([
    ['assassin-asn-22', [S.HEAD, S.LEFT_TORSO]],
    ['assassin-asn-25', [S.HEAD, S.LEFT_UPPER_ARM]],
    ['fire-falcon-prime', [S.HEAD, S.LEFT_UPPER_ARM]],
    ['red-shift-standard', [S.HEAD, S.LEFT_TORSO, S.RIGHT_TORSO]],
  ])('keeps the hull of %s, which the lost head left open', (id, roots) => {
    // An open hull has no volume to speak of, and was taken for a thin scrap.
    const [print] = releasedModels(id);
    const faults: string[] = [];
    for (const level of LEVELS) {
      const body = print.mesh(level);
      const cuts = defaultBipedSectionCuts(body);
      const lost = roots.flatMap((root) => sectionSubtree(root));
      const count = (mesh: readonly IMiniatureSurface[]) =>
        mesh.reduce(
          (n, s) => n + (s.group === G.Upper ? s.indices.length / 3 : 0),
          0,
        );
      const plain = count(segmentBodySurfaces(body, lost, cuts).surfaces);
      const left = count(asInGame(body, lost, cuts).surfaces);
      if (left < 0.8 * plain) faults.push(`${level}: ${left} of ${plain}`);
    }
    expect(faults).toEqual([]);
  });

  it('excepts only prints that have no cuts of their own', () => {
    for (const id of Object.keys(UNREPAIRED)) {
      expect(releasedModels(id)).toHaveLength(1);
      expect(PREPARED_HARDPOINTS.table(id)).toBeUndefined();
    }
  });

  it('does not take a repair that leaves more of the Notos A open', () => {
    // The print has holes at this shoulder. The repair traces one more loop
    // there, but its cap opens 6 units more than the plain cut does.
    const [print] = releasedModels('notos-a');
    const body = print.mesh(LEVELS[0]);
    const cuts = defaultBipedSectionCuts(body);
    const { surfaces } = asInGame(body, [S.RIGHT_UPPER_ARM], cuts);
    const open = [...gapLengths(body, surfaces, G.Upper).values()];
    expect(open.reduce((sum, x) => sum + x, 0)).toBeLessThan(24.9);
  });
});
