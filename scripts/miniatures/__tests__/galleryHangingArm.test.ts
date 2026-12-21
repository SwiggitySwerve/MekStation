/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as Config } from '@/types/unit/BattleMechInterfaces';

import { fitCheekBank, pairedCheekBank } from '../gallery/cheekBank';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'atlas-as7-d';
async function readSource() {
  const { job, recipes, directory } = exactGalleryPrint(id, 'atlas-r3');
  const roster = await readGalleryRoster(id, Config.BIPED);
  return selectGalleryPrint(job, recipes, new Map([[id, roster]]), directory);
}
let fixture: ReturnType<typeof readSource> | undefined;
const source = () => (fixture ??= readSource());

itWithModels(
  'severs the whole hanging arm below the Atlas shoulder without classifying the upper-arm tube as a gun',
  async () => {
    const print = await source();
    expect(print.score).toMatchObject({ identified: false, paired: 0 });
    const bank = pairedCheekBank(print)!;
    for (const level of ['studio', 'board'] as const) {
      const body = print[level].strip.surfaces;
      const { refined } = galleryCutPlan(body, print.geometry);
      const { cuts } = fitCheekBank(body, refined, bank[level])!;
      const before = stripMesh(body, G.Upper);
      const depth = (mesh: typeof before, x: number, z: number) =>
        frontFace(mesh, undefined, x, z, 1).depth;
      const damage = (root: S) => {
        const omitted = sectionSubtree(root, Config.BIPED);
        const active = cuts.filter((c) => omitted.includes(c.section));
        const after = segmentBodySurfaces(body, omitted, active).surfaces;
        expect(countOpenSeams(body, after, active)).toBe(0);
        return stripMesh(after, G.Upper);
      };
      for (const [sign, arm, forearm, torso] of [
        [1, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_TORSO],
        [-1, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_TORSO],
      ] as const) {
        const lost = damage(arm),
          distal = damage(forearm),
          side = damage(torso);
        // The inner half of the original upper arm remained as a vertical sliver.
        for (const x of [11.5, 12, 13]) {
          const prior = depth(before, sign * x, 38.25);
          expect(Number.isFinite(prior)).toBe(true);
          expect(depth(lost, sign * x, 38.25)).toBe(-Infinity);
          expect(depth(distal, sign * x, 38.25)).toBeCloseTo(prior, 4);
          expect(depth(side, sign * x, 38.25)).toBe(-Infinity);
        }
        for (const [x, z] of [
          [7.5, 38.25],
          [14, 45],
          [-12, 38.25],
        ]) {
          const prior = depth(before, sign * x, z);
          expect(Number.isFinite(prior)).toBe(true);
          expect(depth(lost, sign * x, z)).toBeCloseTo(prior, 4);
        }
        expect(depth(side, sign * 14, 45)).toBe(-Infinity);
        expect(Number.isFinite(depth(before, sign * 12, 33.5))).toBe(true);
        expect(depth(distal, sign * 12, 33.5)).toBe(-Infinity);
      }
    }
  },
  30000,
);

itWithModels(
  'keeps the old arm cuts when a long board triangle bridges the apparent gap on just one side',
  async () => {
    const print = await source();
    const { board } = print;
    // No vertex lies inside the gap. The full triangle crosses it below the shoulder.
    const bridge = {
      group: G.Upper,
      material: M.Armor,
      positions: new Float32Array([7, -4, 37, 13, -4, 37, 13, -5, 38]),
      indices: new Uint32Array([0, 1, 2]),
      normals: new Float32Array(9),
    };
    const surfaces = [...board.strip.surfaces, bridge];
    const bank = pairedCheekBank({
      ...print,
      board: { ...board, strip: { ...board.strip, surfaces } },
    })!;
    expect(bank).toBeDefined();
    const body = print.studio.strip.surfaces;
    const { refined } = galleryCutPlan(body, print.geometry);
    const result = fitCheekBank(body, refined, bank.studio)!;
    const arm = refined.find((c) => c.section === S.RIGHT_UPPER_ARM);
    expect(result.cuts.find((c) => c.section === S.RIGHT_UPPER_ARM)).toBe(arm);
  },
  30000,
);
