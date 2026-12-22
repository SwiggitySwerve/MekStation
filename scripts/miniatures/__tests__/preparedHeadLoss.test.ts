/**
 * Head loss on every released model of a prepared body. `loadBattleParts.ts`
 * applies one table to two kinds of mesh: the original gallery print, which a
 * player sees by default, and each weapon mount with its weapons fused in.
 * Both are cut here with the runtime's own segmentation, alone and together
 * with the losses that share a border with the head.
 *
 * Wes, 2026-12-21: "head destruction should probably be slanted so most of the
 * identifiable parts of head is gone but doesn't leave weird blocky indent".
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  ISectionCut,
  ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { newlyLoose } from '../gallery/loosePieces';
import { loseSections } from '../gallery/sectionLoss';
import { countOpenSeams } from '../gallery/verifySeams';
import { LEVELS } from '../mounts/geometry';
import {
  heightOver,
  newGaps,
  UPPER_HULL,
  visorTriangles,
} from './headLoss.test-support';
import { releasedModels } from './preparedBody.test-support';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.setTimeout(300_000);

interface IHeadCase {
  readonly id: string;
  /** The column the head fills on the intact print. */
  readonly head: ISectionCutBounds;
  /** The stump: height of its face at depth 0 and its rise towards the back. */
  readonly stump: { readonly height: number; readonly rise: number };
  /** Losses whose own cuts are closed, so that any fault is the head's. */
  readonly losses: readonly ILoss[];
}

type ILoss = readonly [string, readonly S[]];

const HEAD_OR_ARMS: readonly ILoss[] = [
  ['the head alone', []],
  ['both arms', [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM]],
];
const ALL_LOSSES: readonly ILoss[] = [
  ...HEAD_OR_ARMS,
  ['the left torso', [S.LEFT_TORSO]],
  ['the right torso', [S.RIGHT_TORSO]],
  ['both side torsos', [S.LEFT_TORSO, S.RIGHT_TORSO]],
];

const CASES: readonly IHeadCase[] = [
  {
    id: 'panther-alley-cat-1',
    head: { lo: [-3.75, -6.5, 39], hi: [3.75, 7, 50] },
    stump: { height: 42.6, rise: 0.31 },
    losses: ALL_LOSSES,
  },
  {
    // The face ends on a ledge over the CT chin housings (top z 26.8), so
    // look above that ledge. A side-torso loss leaves an open wall and loose
    // laser housings of its own here, with the head still on.
    id: 'catapult-cplt-c1',
    head: { lo: [-4.4, 6.9, 27], hi: [4.4, 21.5, 51] },
    stump: { height: 48, rise: 1.235 },
    losses: HEAD_OR_ARMS,
  },
];

describeWithModels('head loss on the released prepared bodies', () => {
  describe.each(CASES)('$id', ({ id, head, stump, losses }) => {
    const table = PREPARED_HARDPOINTS.table(id)!;
    const cuts = table.sectionCuts!;
    const headCut = cuts.find((c) => c.section === S.HEAD)!;
    const ceiling = (y: number) => stump.height - stump.rise * y;
    const models = releasedModels(id);

    const lose = (
      body: readonly IMiniatureSurface[],
      lost: readonly S[],
      using: readonly ISectionCut[] = cuts,
    ) => loseSections(body, lost, using, table.configuration).after;

    const [middleX, middleY] = [0, 1].map((k) => (head.lo[k] + head.hi[k]) / 2);
    const quarters = (
      [
        ['left', head.lo[0], middleX],
        ['right', middleX, head.hi[0]],
      ] as const
    ).flatMap(([side, x0, x1]) =>
      (
        [
          ['back', head.lo[1], middleY],
          ['front', middleY, head.hi[1]],
        ] as const
      ).map(([end, y0, y1]) => ({
        name: `${end} ${side}`,
        column: {
          lo: [x0, y0, head.lo[2]],
          hi: [x1, y1, head.hi[2]],
        } satisfies ISectionCutBounds,
      })),
    );

    /** What every check finds on one mesh, under the check's own name. */
    function read(
      body: readonly IMiniatureSurface[],
    ): ReadonlyMap<string, readonly string[]> {
      const found = new Map<string, readonly string[]>();
      const headless = lose(body, [S.HEAD]);

      const open = countOpenSeams(body, headless, [headCut]);
      found.set(
        'open seams',
        open ? [`the head alone: ${open} open seams`] : [],
      );

      const stump: string[] = [];
      if (!visorTriangles(body, head)) stump.push('intact: no visor to lose');
      if (!(heightOver(body, G.Upper, head, ceiling) > 1))
        stump.push('intact: no helmet over the stump');
      const visor = visorTriangles(headless, head);
      const over = heightOver(headless, G.Upper, head, ceiling);
      if (visor || over > 0.05)
        stump.push(`the head alone: visor ${visor}, over ${over.toFixed(2)}`);
      found.set('stump', stump);

      found.set(
        'taken',
        quarters.flatMap(({ name, column }) => {
          const top = heightOver(headless, G.Upper, column, ceiling);
          return top < -0.1
            ? [`the head alone: ${name} below the face by ${top.toFixed(2)}`]
            : [];
        }),
      );

      // Another loss can leave a hole or a loose piece of its own, so compare
      // each with the same losses and the head still on.
      for (const [loss, roots] of losses) {
        const before = lose(body, roots);
        const after = roots.length ? lose(body, [S.HEAD, ...roots]) : headless;
        const gaps = newGaps(before, after, G.Upper).length;
        found.set(
          `gaps with ${loss}`,
          gaps ? [`${loss}: ${gaps} new gaps`] : [],
        );
        const loose = newlyLoose(before, UPPER_HULL)(after).length;
        found.set(
          `loose pieces with ${loss}`,
          loose ? [`${loss}: ${loose} new loose pieces`] : [],
        );
      }
      return found;
    }

    // Decoding and cutting a mesh cost far more than any assertion, so each
    // model level is decoded once, cut once per loss, judged by every check
    // and dropped before the next one is read.
    const judged = new Map<string, { checked: number; faults: string[] }>();
    // A check that never ran has no entry, so it cannot pass for a clean one.
    const clean = { checked: models.length * LEVELS.length, faults: [] };
    let sample: readonly IMiniatureSurface[];

    beforeAll(() => {
      // Several mounts carry byte-identical meshes, which read the same. The
      // digest leaves out group and material, and the checks read both.
      const readings = new Map<string, ReturnType<typeof read>>();
      for (const model of models)
        for (const level of LEVELS) {
          const body = model.mesh(level);
          sample ??= body;
          const key =
            surfaceDigest(body) +
            body.map((s) => `${s.group}/${s.material}`).join();
          const reading = readings.get(key) ?? read(body);
          readings.set(key, reading);
          for (const [check, faults] of reading) {
            const so = judged.get(check) ?? { checked: 0, faults: [] };
            so.checked += 1;
            so.faults.push(
              ...faults.map((f) => `${model.name} ${level}, ${f}`),
            );
            judged.set(check, so);
          }
        }
    }, 600_000);

    it('slopes from the back of the head down to the front', () => {
      const [x, y, z] = headCut.plane.normal;
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
      expect(x).toBe(0);
      expect((Math.atan2(y, z) * 180) / Math.PI).toBeGreaterThanOrEqual(12);
      expect((Math.atan2(y, z) * 180) / Math.PI).toBeLessThanOrEqual(75);
    });

    it('leaves no open seam on any model with the head alone lost', () => {
      expect(models.length).toBeGreaterThan(1);
      expect(judged.get('open seams')).toEqual(clean);
    });

    it.each(losses)('opens no gap on any model with %s lost', (loss) => {
      expect(judged.get(`gaps with ${loss}`)).toEqual(clean);
    });

    it('leaves no visor and no helmet over the stump on any model', () => {
      expect(judged.get('stump')).toEqual(clean);
    });

    it('takes no more than the head from any model', () => {
      // The cut cannot reach past its box, and inside the box the kept hull
      // must still come up to the reviewed face in every quarter: at the back
      // and the front, on the left and the right.
      const { lo, hi } = headCut.bounds!;
      for (const k of [0, 1, 2]) {
        expect(lo[k]).toBeGreaterThan(head.lo[k] - 0.2);
        expect(hi[k]).toBeLessThan(head.hi[k] + 0.2);
      }
      expect(judged.get('taken')).toEqual(clean);
    });

    it('sees the visor when the cut is raised above it', () => {
      const [x, y, z] = headCut.plane.point;
      const raised = cuts.map((c) =>
        c === headCut
          ? { ...c, plane: { ...c.plane, point: [x, y, z + 6] as const } }
          : c,
      );
      expect(
        visorTriangles(lose(sample, [S.HEAD], raised), head),
      ).toBeGreaterThan(0);
    });

    it.each(losses)(
      'leaves no loose piece on any model with %s lost',
      (loss) => {
        expect(judged.get(`loose pieces with ${loss}`)).toEqual(clean);
      },
    );
  });
});
