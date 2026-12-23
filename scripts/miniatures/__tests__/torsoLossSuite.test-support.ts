/**
 * Arm and side-torso loss on every released model of the Catapult C1 body: the
 * original print and each weapon mount built on it, cut with the runtime's own
 * segmentation at both levels of detail. Each side has its own test file, so
 * that two Jest workers can share the work: the sides' cuts are independent.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 *   Scenario: Side-torso loss on the Catapult C1
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { BODY_SIDES } from '../gallery/bodySides';
import { readGalleryRoster } from '../gallery/rosters';
import { loseSections } from '../gallery/sectionLoss';
import { LEVELS, MountLevel } from '../mounts/geometry';
import { newGaps } from './headLoss.test-support';
import { releasedModels } from './preparedBody.test-support';
import {
  type IIntactC1,
  pieceCounts,
  readIntactC1,
  slopedCutFaults,
  TORSO_LOSSES,
  torsoLossFaults,
  withWalls,
} from './torsoLoss.test-support';

const ID = 'catapult-cplt-c1';
/** The mech's tonnage sets every gun's size. */
const TONNAGE = 65;

/** What each released mesh holds: hip tops, the shells of one arm and the
 * shells of one launcher pod. A rebuilt model that changes a number fails
 * here, so that no piece drops out of the checks unseen. */
const COUNTS: Record<
  string,
  Record<MountLevel, { tops: number; arm: number; pod: number }>
> = {
  'miniatures/catapult-cplt-c1': {
    studio: { tops: 2, arm: 5, pod: 1 },
    board: { tops: 3, arm: 5, pod: 1 },
  },
  'miniature-mounts/trial-c1-lrm': {
    studio: { tops: 2, arm: 33, pod: 29 },
    board: { tops: 3, arm: 25, pod: 21 },
  },
  'miniature-mounts/trial-c1-butterbee': {
    studio: { tops: 2, arm: 32, pod: 27 },
    board: { tops: 3, arm: 24, pod: 19 },
  },
};

/** The losses of one side. Losing both side torsos counts as the left's. */
function lossesOf(sign: number): readonly (readonly S[])[] {
  const [left] = BODY_SIDES;
  return TORSO_LOSSES.filter(
    (lost) =>
      (lost.includes(left.arm) || lost.includes(left.torso)) === sign < 0,
  );
}

export function describeTorsoLoss({
  name,
  sign,
  arm,
  torso,
}: (typeof BODY_SIDES)[number]): void {
  const table = PREPARED_HARDPOINTS.table(ID)!;
  const cuts = table.sectionCuts!;
  const models = releasedModels(ID);
  /** The seats the stock Catapult C1 arms. */
  let seats: ReadonlySet<string>;

  beforeAll(async () => {
    const { loadout } = await readGalleryRoster(ID, table.configuration);
    const fit = assembleCustomMount({
      tonnage: TONNAGE,
      assetId: ID,
      level: MountLevel.Board,
      bodySurfaces: [],
      table,
      loadout,
    });
    seats = new Set(fit.placements.map((p) => p.hardpointId));
  });

  const faultsAfter = (
    intact: IIntactC1,
    lost: readonly S[],
    using: readonly ISectionCut[],
  ) =>
    torsoLossFaults(
      intact,
      loseSections(intact.body, lost, using, table.configuration),
    );

  const gapsWithout = (
    body: readonly IMiniatureSurface[],
    using: readonly ISectionCut[],
  ) => {
    const { after } = loseSections(body, [torso], using, table.configuration);
    return newGaps(body, after, G.Upper);
  };

  it('covers the print and every weapon mount on the body', () => {
    expect(models.map((m) => m.name).sort()).toEqual(
      Object.keys(COUNTS).sort(),
    );
  });

  describe.each(models)('$name', (model) => {
    describe.each(LEVELS)('%s', (level) => {
      let body: IMiniatureSurface[];
      let intact: IIntactC1;
      beforeAll(() => {
        body = model.mesh(level);
        intact = readIntactC1(body, table, seats);
      });

      it('holds every piece the checks read', () => {
        const { tops, arm: shells, pod } = COUNTS[model.name][level];
        expect(seats.size).toBe(6);
        expect(pieceCounts(intact)).toEqual({
          antenna: 1,
          tops,
          pelvis: 2,
          others: 12,
          crossing: 3,
          arms: [shells, shells],
          weapons: Object.fromEntries(
            [...seats].map((id) => [id, id.endsWith('-pod') ? pod : 2]),
          ),
        });
      });

      it.each(
        lossesOf(sign).map((lost) => [lost.join(' and '), lost] as const),
      )('stays closed and whole with %s lost', (_, lost) => {
        expect(faultsAfter(intact, lost, cuts)).toEqual([]);
      });

      // A wall that only closes at one exact value would reopen with the next
      // rebuild of the model. The order of each side's boxes matters here (see
      // `IBodyCutConfig.sectionCuts`). Not tried: 4.718 to 4.72, where a hull
      // vertex of the board print's right side grazes the wall and leaves one
      // sliver edge.
      it.each([4.75, 5])(
        'closes the side torso with the side walls at |x| %s',
        (wall) => {
          const moved = withWalls(cuts, wall);
          expect(moved).not.toEqual(cuts);
          expect(gapsWithout(body, moved)).toHaveLength(0);
        },
      );

      it('keeps the sloped cut clear of the hip top and the hull', () => {
        expect(slopedCutFaults(intact, cuts, name)).toEqual([]);
      });
    });
  });

  // Bad cuts that an earlier form of these checks passed.
  describe('bad cuts on the print', () => {
    let intact: IIntactC1;
    beforeAll(() => {
      intact = readIntactC1(models[0].mesh(MountLevel.Board), table, seats);
    });

    it('reports a missing upper wall box', () => {
      // Only the upper wall box of a side clips above the antenna's foot.
      const bad = cuts.filter(
        (c) =>
          !(
            c.section === torso &&
            c.mode === SectionCutMode.CLIP_AND_CAP &&
            c.bounds!.hi[2] > 45
          ),
      );
      expect(bad).toHaveLength(cuts.length - 1);
      expect(faultsAfter(intact, [torso], bad)).toContainEqual(
        expect.stringMatching(
          new RegExp(`^${name}: \\d+ triangles beyond the wall$`),
        ),
      );
    });

    // The orders that `IBodyCutConfig.sectionCuts` warns of, each on the print
    // that shows it: the left's upper wall box first, the right's sloped box.
    it('reports a gap when the wrong box of the side torso comes first', () => {
      const left = sign < 0;
      const moved = withWalls(cuts, 5);
      const [first, ...more] = moved.filter(
        (c) =>
          c.section === torso &&
          c.mode === SectionCutMode.CLIP_AND_CAP &&
          (left ? c.bounds!.hi[2] > 45 : c.plane.normal[2] !== 0),
      );
      expect(more).toEqual([]);
      const print = models[0].mesh(left ? MountLevel.Studio : MountLevel.Board);
      expect(gapsWithout(print, moved)).toEqual([]);
      const bad = [first, ...moved.filter((c) => c !== first)];
      expect(gapsWithout(print, bad)).not.toEqual([]);
    });

    it('reports an arm cut that reaches into the rear torso', () => {
      const x = sign * 5.75;
      const bad = cuts.map((c) => {
        if (c.section !== arm) return c;
        const { lo, hi } = c.bounds!;
        const [, y, z] = c.plane.point;
        return {
          ...c,
          plane: { ...c.plane, point: [x, y, z] as const },
          bounds:
            sign < 0
              ? { lo, hi: [x, hi[1], hi[2]] as const }
              : { lo: [x, lo[1], lo[2]] as const, hi },
        };
      });
      expect(bad).not.toEqual(cuts);
      // On the board print the left cut falls just short of that shell.
      const studio = readIntactC1(
        models[0].mesh(MountLevel.Studio),
        table,
        seats,
      );
      expect(faultsAfter(studio, [arm], bad)).toContainEqual(
        expect.stringMatching(/^shell x .*: gone$/),
      );
    });

    it('reports an arm box that leaves the connection behind', () => {
      const bad = cuts.map((c) =>
        c.section === arm
          ? {
              ...c,
              bounds: {
                lo: [c.bounds!.lo[0], 1, c.bounds!.lo[2]] as const,
                hi: c.bounds!.hi,
              },
            }
          : c,
      );
      expect(bad).not.toEqual(cuts);
      expect(faultsAfter(intact, [arm], bad)).toContainEqual(
        expect.stringMatching(new RegExp(`^${name} arm shell .*: whole$`)),
      );
    });
  });
}
