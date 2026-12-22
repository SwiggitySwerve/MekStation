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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  ISectionCut,
  ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { decodeSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import {
  assetIdentity,
  type IMiniatureAsset,
} from '@/components/gameplay/miniatureAssets/pack';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { countOpenSeams } from '../gallery/verifySeams';
import { LEVELS, type MountLevel } from '../mounts/geometry';
import {
  heightOver,
  loosePieces,
  newGaps,
  visorTriangles,
} from './headLoss.test-support';
import { preparedBodyModels } from './preparedBody.test-support';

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

interface IReleased {
  readonly name: string;
  readonly mesh: (level: MountLevel) => IMiniatureSurface[];
}

function released(folder: string, model: IMiniatureAsset): IReleased {
  return {
    name: `${folder}/${model.id}`,
    mesh: (level) =>
      decodeSurfaces(
        new Uint8Array(
          readFileSync(join('public', folder, `${model.id}.${level}.glb`)),
        ).buffer,
        assetIdentity(model, level),
      ),
  };
}

/** The original print of a body, then every weapon mount built on it. */
function releasedModels(id: string): readonly IReleased[] {
  const { bodies } = JSON.parse(
    readFileSync('public/miniatures/manifest.json', 'utf8'),
  ) as { bodies: { models: IMiniatureAsset[] }[] };
  const print = bodies.flatMap((b) => b.models).find((m) => m.id === id)!;
  return [
    released('miniatures', print),
    ...preparedBodyModels(id).map((m) => released('miniature-mounts', m)),
  ];
}

describeWithModels('head loss on the released prepared bodies', () => {
  describe.each(CASES)('$id', ({ id, head, stump, losses }) => {
    const table = PREPARED_HARDPOINTS.table(id)!;
    const cuts = table.sectionCuts!;
    const headCut = cuts.find((c) => c.section === S.HEAD)!;
    const ceiling = (y: number) => stump.height - stump.rise * y;
    const models = releasedModels(id);

    const sections = (roots: readonly S[]) => [
      ...new Set(roots.flatMap((r) => sectionSubtree(r, table.configuration))),
    ];
    const lose = (
      body: readonly IMiniatureSurface[],
      omitted: readonly S[],
      using: readonly ISectionCut[] = cuts,
    ) => segmentBodySurfaces(body, omitted, using).surfaces;
    it('slopes from the back of the head down to the front', () => {
      const [x, y, z] = headCut.plane.normal;
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
      expect(x).toBe(0);
      expect((Math.atan2(y, z) * 180) / Math.PI).toBeGreaterThanOrEqual(12);
      expect((Math.atan2(y, z) * 180) / Math.PI).toBeLessThanOrEqual(75);
    });

    it('leaves no open seam on any model with the head alone lost', () => {
      const faults: string[] = [];
      for (const model of models)
        for (const level of LEVELS) {
          const body = model.mesh(level);
          const open = countOpenSeams(body, lose(body, [S.HEAD]), [headCut]);
          if (open) faults.push(`${model.name} ${level}: ${open}`);
        }
      expect(models.length).toBeGreaterThan(1);
      expect(faults).toEqual([]);
    });

    // Another loss can leave a hole of its own, so compare each model with
    // the same losses and its head still on.
    it.each(losses)('opens no gap on any model with %s lost', (_, roots) => {
      const others = sections(roots);
      const faults: string[] = [];
      for (const model of models)
        for (const level of LEVELS) {
          const body = model.mesh(level);
          const gaps = newGaps(
            others.length ? lose(body, others) : body,
            lose(body, [S.HEAD, ...others]),
            G.Upper,
          );
          if (gaps.length)
            faults.push(`${model.name} ${level}: ${gaps.length}`);
        }
      expect(faults).toEqual([]);
    });

    it('leaves no visor and no helmet over the stump on any model', () => {
      const faults: string[] = [];
      for (const model of models)
        for (const level of LEVELS) {
          const body = model.mesh(level);
          expect(visorTriangles(body, head)).toBeGreaterThan(0);
          expect(heightOver(body, G.Upper, head, ceiling)).toBeGreaterThan(1);
          const kept = lose(body, [S.HEAD]);
          const visor = visorTriangles(kept, head);
          const over = heightOver(kept, G.Upper, head, ceiling);
          if (visor || over > 0.05)
            faults.push(
              `${model.name} ${level}: visor ${visor}, over ${over.toFixed(2)}`,
            );
        }
      expect(faults).toEqual([]);
    });

    it('takes no more than the head from any model', () => {
      // The cut cannot reach past its box, and inside the box the kept hull
      // must still come up to the reviewed face, at the back and at the front.
      const { lo, hi } = headCut.bounds!;
      for (const k of [0, 1, 2]) {
        expect(lo[k]).toBeGreaterThan(head.lo[k] - 0.2);
        expect(hi[k]).toBeLessThan(head.hi[k] + 0.2);
      }
      const middle = (head.lo[1] + head.hi[1]) / 2;
      const halves: readonly (readonly [string, ISectionCutBounds])[] = [
        ['back', { ...head, hi: [head.hi[0], middle, head.hi[2]] }],
        ['front', { ...head, lo: [head.lo[0], middle, head.lo[2]] }],
      ];
      const faults: string[] = [];
      for (const model of models)
        for (const level of LEVELS) {
          const kept = lose(model.mesh(level), [S.HEAD]);
          for (const [name, half] of halves) {
            const top = heightOver(kept, G.Upper, half, ceiling);
            if (top < -0.1)
              faults.push(`${model.name} ${level} ${name}: ${top.toFixed(2)}`);
          }
        }
      expect(faults).toEqual([]);
    });

    it('sees the visor when the cut is raised above it', () => {
      const [x, y, z] = headCut.plane.point;
      const raised = cuts.map((c) =>
        c === headCut
          ? { ...c, plane: { ...c.plane, point: [x, y, z + 6] as const } }
          : c,
      );
      const body = models[0].mesh(LEVELS[0]);
      expect(
        visorTriangles(lose(body, [S.HEAD], raised), head),
      ).toBeGreaterThan(0);
    });

    it.each(losses)(
      'leaves no loose piece on any model with %s lost',
      (_, roots) => {
        const others = sections(roots);
        const faults: string[] = [];
        for (const model of models)
          for (const level of LEVELS) {
            const body = model.mesh(level);
            const before = loosePieces(
              others.length ? lose(body, others) : body,
              G.Upper,
            );
            const after = loosePieces(lose(body, [S.HEAD, ...others]), G.Upper);
            for (const piece of after)
              if (!before.has(piece))
                faults.push(`${model.name} ${level}: ${piece}`);
          }
        expect(faults).toEqual([]);
      },
    );
  });
});
