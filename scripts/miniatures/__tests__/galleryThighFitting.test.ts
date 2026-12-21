/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { registerFlankPlates } from '../gallery/cutsFlankPlates';
import { selectedShells } from '../gallery/cutsShell';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import {
  shellTree,
  shellWitness,
  witnessedShell,
} from '../gallery/stripShellGeometry';
import { ShellContacts } from '../gallery/stripSupports';
import { attached } from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const read = galleryPrintFixture(
  'deva-c-dva-o-invictus',
  C.BIPED,
  'deva-c-dva-ob-infernus',
);

for (const level of ['board', 'studio'] as const) {
  itWithModels(
    'keeps the Infernus thigh fitting only while its joint survives on ' +
      level,
    async () => {
      const pick = await read();
      const {
        strip: { surfaces: body },
        paired,
        cutPlan,
      } = pick[level];
      const { refined } = cutPlan ?? galleryCutPlan(body, pick.geometry);
      const cuts = registerFlankPlates(body, refined, paired, C.BIPED);
      const mesh = stripMesh(body, G.Lower);
      const fitting = mesh.shells[19],
        witness = shellWitness(fitting);
      const detail = shellTree(mesh, fitting.id);
      expect(new ShellContacts(mesh).neighbors(fitting.id)).toEqual([1]);
      expect(attached(detail, G.Upper, body)).toBe(false);
      const lost = sectionSubtree(S.LEFT_THIGH, C.BIPED);
      const before = segmentBodySurfaces(body, lost, refined).surfaces;
      const after = segmentBodySurfaces(body, lost, cuts).surfaces;
      const residual = stripMesh(before, G.Lower);
      const old = witnessedShell(residual, witness)!;
      const current = stripMesh(after, G.Lower);
      const selection = cuts.filter((c) => lost.includes(c.section));
      expect(countOpenSeams(body, after, selection)).toBe(0);
      const original = refined.find((c) => c.section === S.LEFT_THIGH)!;
      const replacement = cuts.find((c) => c.section === S.LEFT_THIGH)!;
      for (const c of refined.filter(
        (c) => c.group === G.Lower && c !== original,
      ))
        expect(cuts).toContain(c);
      if (level === 'studio') {
        expect(new ShellContacts(residual).neighbors(old.id)).toHaveLength(1);
        expect(replacement).toBe(original);
        expect(surfaceDigest(after)).toBe(surfaceDigest(before));
        return;
      }
      expect(new ShellContacts(residual).neighbors(old.id)).toEqual([]);
      expect(witnessedShell(current, witness)).toBeUndefined();
      const edit = new StripEdits(residual);
      expect(edit.remove(old.triangles)).toBe(true);
      expect(surfaceDigest(after)).toBe(surfaceDigest(edit.apply(before)));
      expect(selectedShells(body, mesh, replacement).map((s) => s.id)).toEqual([
        ...selectedShells(body, mesh, original).map((s) => s.id),
        fitting.id,
      ]);
      // A second support above the conversion waist changes ownership.
      // Repeat the same arm registration with a real intersecting brace.
      const geometry = new BoxGeometry(0.5, 2, 1.5).translate(
        -8.1,
        -4.9,
        28.45,
      );
      const brace: IMiniatureSurface = {
        group: G.Upper,
        material: M.Frame,
        positions: new Float32Array(geometry.getAttribute('position').array),
        normals: new Float32Array(geometry.getAttribute('normal').array),
        indices: new Uint32Array(geometry.getIndex()!.array),
      };
      expect(attached(detail, G.Upper, [brace])).toBe(true);
      const kept = registerFlankPlates(
        [...body, brace],
        refined,
        paired,
        C.BIPED,
      );
      expect(kept.find((c) => c.section === S.LEFT_UPPER_ARM)).toEqual(
        cuts.find((c) => c.section === S.LEFT_UPPER_ARM),
      );
      expect(kept.find((c) => c.section === S.LEFT_THIGH)).toBe(original);
    },
    90000,
  );
}
