/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { registerFlankPlates } from '../gallery/cutsFlankPlates';
import { selectedShells } from '../gallery/cutsShell';
import { prepareBody } from '../gallery/prepare';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'deva-c-dva-o-invictus';
const model = 'deva-c-dva-ob-infernus';
const read = galleryPrintFixture(ref, C.BIPED, model);
const sides = [
  [S.LEFT_TORSO, S.LEFT_UPPER_ARM, -1],
  [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, 1],
] as const;

for (const level of ['studio', 'board'] as const) {
  const studio = level === 'studio';
  const arms = studio
    ? [
        [3, 23, 24, 38, 39, 40, 41, 42, 43, 47, 49],
        [4, 25, 26, 44, 48],
      ]
    : [
        [3, 20, 21, 34, 35, 36, 37, 38, 39, 43, 45],
        [4, 22, 23, 40, 44],
      ];
  async function trial() {
    const pick = await read();
    const {
      strip: { surfaces: body },
      paired,
      cutPlan,
    } = pick[level];
    const { refined } = cutPlan ?? galleryCutPlan(body, pick.geometry);
    const cuts = registerFlankPlates(body, refined, paired, C.BIPED);
    const mesh = stripMesh(body, G.Upper);
    const after = (...roots: S[]) => {
      const removed = roots.flatMap((r) => sectionSubtree(r, C.BIPED));
      const selected = cuts.filter((c) => removed.includes(c.section));
      const { surfaces } = segmentBodySurfaces(body, removed, selected);
      expect(countOpenSeams(body, surfaces, selected)).toBe(0);
      return stripMesh(surfaces, G.Upper);
    };
    return { body, cuts, paired, refined, mesh, after };
  }

  itWithModels(
    'takes both complete Infernus gun arms and only their own fittings on ' +
      level,
    async () => {
      const { body, cuts, paired, refined, mesh, after } = await trial();
      const contacts = new ShellContacts(mesh);
      const studs = studio ? [23, 24, 47] : [20, 21, 43];
      for (const id of studs) expect(contacts.neighbors(id)).toEqual([3]);
      for (const [i, [, arm]] of sides.entries()) {
        const selected = selectedShells(
          body,
          mesh,
          cuts.find((c) => c.section === arm)!,
        );
        expect(selected.map((s) => s.id)).toEqual(arms[i]);
        const remaining = after(arm);
        for (const s of mesh.shells)
          expect(!!witnessedShell(remaining, shellWitness(s))).toBe(
            !arms[i].includes(s.id),
          );
      }
      const unrelated = paired.map((r, i) =>
        i ? r : { ...r, center: [0, r.center[1], r.center[2]] as const },
      );
      expect(registerFlankPlates(body, refined, unrelated, C.BIPED)).toBe(
        refined,
      );
      expect(registerFlankPlates(body, refined, paired.slice(1), C.BIPED)).toBe(
        refined,
      );
    },
    90000,
  );

  itWithModels(
    'removes both sloped Infernus chest panels without the center fasteners, hips or opposite arm on ' +
      level,
    async () => {
      const { mesh, after } = await trial();
      const keep = studio ? [16, 19, 29, 37] : [13, 16, 26];
      const face = (m: typeof mesh, x: number) =>
        frontFace(m, undefined, x, 38, 1).depth;
      for (const [i, [torso, arm, sign]] of sides.entries()) {
        const withoutArm = after(arm),
          withoutTorso = after(torso);
        for (const x of [4.5, 7, 9]) {
          const original = face(mesh, sign * x);
          expect(original).toBeGreaterThan(0);
          expect(face(withoutArm, sign * x)).toBeCloseTo(original, 5);
          expect(face(withoutTorso, sign * x)).toBe(-Infinity);
          expect(face(withoutTorso, -sign * x)).toBeCloseTo(
            face(mesh, -sign * x),
            5,
          );
        }
        for (const id of [...keep, ...arms[1 - i]])
          expect(
            witnessedShell(withoutTorso, shellWitness(mesh.shells[id])),
          ).toBeDefined();
        for (const id of arms[i])
          expect(
            witnessedShell(withoutTorso, shellWitness(mesh.shells[id])),
          ).toBeUndefined();
        after(torso, sides[1 - i][1]);
      }
      const core = after(S.LEFT_TORSO, S.RIGHT_TORSO);
      for (const id of keep)
        expect(
          witnessedShell(core, shellWitness(mesh.shells[id])),
        ).toBeDefined();
    },
    90000,
  );
}

itWithModels(
  'seats both torso plugs on surviving Infernus armor and preserves both artist bores',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(ref, model);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe(model);
    expect(record.approved).toBe(false);
    const pick = await read();
    for (const level of ['studio', 'board'] as const) {
      const fit = record.levels[level];
      const body = pick[level].strip.surfaces;
      const chest = stripMesh(
        segmentBodySurfaces(
          body,
          [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM],
          fit.table.sectionCuts,
        ).surfaces,
        G.Upper,
      );
      const intact = stripMesh(body, G.Upper);
      for (const id of ['lt-front', 'lt-rear']) {
        const {
          anchor: { rest },
        } = fit.table.hardpoints.find((s) => s.id === id)!;
        const [x, , z] = rest.origin;
        const sign = rest.forward[1];
        const hit = frontFace(intact, undefined, x, z, sign);
        expect(hit.shell).toBe(2);
        expect(frontFace(chest, undefined, x, z, sign).depth).toBeCloseTo(
          hit.depth,
          5,
        );
      }
      expect(fit.sectionIssues).toEqual([]);
      expect(fit.registrationIssues).toEqual([]);
      expect(fit.customIssues).toEqual([]);
      expect(fit.probeIssues).toEqual([]);
    }
    expect(record.checks.registration).toBe(true);
  },
  120000,
);
