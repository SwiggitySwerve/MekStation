/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { registerFlankPlates } from '../gallery/cutsFlankPlates';
import { clearArmShards } from '../gallery/cutsShard';
import { repairSplitHips } from '../gallery/repairSplitHips';
import { uprightSlices } from '../gallery/shoulderContacts';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const kite = galleryPrintFixture('blood-kite-unknown', C.BIPED, 'blood-kite-2');
const gambit = galleryPrintFixture('gambit-gbt-1g', C.BIPED, 'gambit-gbt-1l');

itWithModels(
  'rejoins the Blood Kite pelvis and pivots, keeping the complete hip when either torso is lost',
  async () => {
    const print = await kite();
    for (const level of ['studio', 'board'] as const) {
      const {
        strip: { surfaces: source },
        paired,
        cutPlan,
      } = print[level];
      const { refined } = cutPlan ?? galleryCutPlan(source, print.geometry);
      const fix = (body: typeof source) =>
        repairSplitHips(body, refined, C.BIPED, paired);
      const repaired = fix(source);
      expect(repaired).toBeDefined();
      const { surfaces, cuts, repairs } = repaired!;
      const lower = stripMesh(surfaces, G.Lower);
      const waist = groupBounds(source, G.Lower).hi[2];
      const joints = lower.shells.filter(
        (s) => s.lo[2] < waist && s.hi[2] > waist,
      );
      expect(joints).toHaveLength(5);
      const core = joints.filter((s) => s.lo[0] < 0 && s.hi[0] > 0);
      expect(core).toHaveLength(3);
      expect(repairs.find((r) => r.section === S.PELVIS)?.shells).toHaveLength(
        3,
      );
      const damage = (id: S) => {
        const omitted = sectionSubtree(id, C.BIPED);
        const selected = cuts.filter((c) => omitted.includes(c.section));
        const after = segmentBodySurfaces(surfaces, omitted, selected);
        expect(countOpenSeams(surfaces, after.surfaces, selected)).toBe(0);
        return after.surfaces;
      };
      const bottom = (b: typeof source) =>
        surfaceDigest(b.filter((s) => s.group === G.Lower));
      for (const [side, arm, thigh, shin, foot, sign] of [
        [
          S.LEFT_TORSO,
          S.LEFT_UPPER_ARM,
          S.LEFT_THIGH,
          S.LEFT_SHIN,
          S.LEFT_FOOT,
          -1,
        ],
        [
          S.RIGHT_TORSO,
          S.RIGHT_UPPER_ARM,
          S.RIGHT_THIGH,
          S.RIGHT_SHIN,
          S.RIGHT_FOOT,
          1,
        ],
      ] as const) {
        expect(bottom(damage(side))).toBe(bottom(surfaces));
        expect(bottom(damage(arm))).toBe(bottom(surfaces));
        const root = joints.find(
          (s) => sign * (sign < 0 ? s.hi[0] : s.lo[0]) > 0,
        )!;
        expect(repairs.find((r) => r.section === thigh)?.shells).toHaveLength(
          1,
        );
        // The print has eleven connected shells per side. The thigh and
        // knee guard remain for shin loss, then the shin for foot loss.
        for (const [id, removed] of [
          [thigh, 11],
          [shin, 9],
          [foot, 8],
        ] as const) {
          const rest = stripMesh(damage(id), G.Lower);
          expect(rest.shells).toHaveLength(lower.shells.length - removed);
          for (const joint of joints)
            expect(!!witnessedShell(rest, shellWitness(joint))).toBe(
              id !== thigh || joint !== root,
            );
          for (const s of lower.shells.filter(
            (s) => sign * (s.lo[0] + s.hi[0]) < 0,
          ))
            expect(witnessedShell(rest, shellWitness(s))).toBeDefined();
        }
      }
      const shifted = source.map((s) => {
        if (s.group !== G.Upper) return s;
        const p = s.positions.slice();
        for (let i = 0; i < p.length; i += 3)
          if (p[i + 2] === waist && p[i] < -9) p[i] += 0.1;
        return { ...s, positions: p };
      });
      expect(fix(shifted)).toBeUndefined();
    }
  },
  90000,
);

itWithModels(
  'removes the Gambit shoulder crest with its flank, never with just its arm',
  async () => {
    const print = await gambit();
    for (const level of ['studio', 'board'] as const) {
      const {
        strip: { surfaces: body },
        paired,
        cutPlan,
      } = print[level];
      const { refined } = cutPlan ?? galleryCutPlan(body, print.geometry);
      const start = clearArmShards(body, refined, C.BIPED, paired);
      const cuts = registerFlankPlates(body, start, paired, C.BIPED);
      expect(
        registerFlankPlates(body, start, paired.slice(0, 1), C.BIPED),
      ).toBe(start);
      const check = createSectionGeometryCheck(body);
      // At z=45 the two curved shoulders rise well above the visor.
      // This slice also sees a narrow bump atop the helmet.
      const crests = (b: typeof body) =>
        uprightSlices(stripMesh(b, G.Upper))(45).filter(
          (p) => p.lo[0] > 2 || p.hi[0] < -2,
        );
      const whole = crests(body);
      expect(whole).toHaveLength(2);
      const damage = (id: S) => {
        const omitted = sectionSubtree(id, C.BIPED);
        const selected = cuts.filter((c) => omitted.includes(c.section));
        const after = segmentBodySurfaces(body, omitted, selected);
        expect(countOpenSeams(body, after.surfaces, selected)).toBe(0);
        return crests(after.surfaces);
      };
      for (const [side, arm, sign] of [
        [S.LEFT_TORSO, S.LEFT_UPPER_ARM, -1],
        [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, 1],
      ] as const) {
        expect(check(cuts.find((c) => c.section === side)!)).toEqual([]);
        expect(damage(arm)).toEqual(whole);
        expect(damage(side)).toEqual(whole.filter((p) => sign * p.lo[0] < 0));
      }
    }
  },
  90000,
);
