/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { selectsExactly } from '../gallery/cutsShell';
import { registerQuadRackDamage } from '../gallery/quadRackDamage';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { createSectionGeometryCheck } from '../gallery/verifySections';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const print = galleryPrintFixture('thunder-fox-tft-a9', C.QUAD);

itWithModels(
  'removes the Thunder Fox gun housings and nested liner without shaving either hip or rear thigh',
  async () => {
    const pick = await print();
    expect(pick.asset.id).toBe('thunder-fox-tft-c3');
    for (const level of LEVELS) {
      const {
        strip: { surfaces: body },
        paired,
      } = pick[level];
      const { refined } = galleryCutPlan(body, pick.geometry);
      const mesh = stripMesh(body, G.Lower);
      const before = surfaceDigest(body);
      const revised = registerQuadRackDamage(body, refined, paired, C.QUAD);
      const flank = [S.LEFT_TORSO, S.RIGHT_TORSO];
      const unaffected = (c: (typeof refined)[number]) =>
        !flank.includes(c.section);
      expect(revised.filter(unaffected)).toEqual(refined.filter(unaffected));
      const links = new ShellContacts(mesh);
      const [liner, hip] = level === 'studio' ? [41, 42] : [34, 35];
      const both = new StripEdits(mesh);
      for (const [i, section] of flank.entries()) {
        const shells = (i ? [3, liner] : [1]).map((id) => mesh.shells[id]);
        // The outboard casting touches the hip, but the hip has its own
        // physical joint with the cockpit shell. Preserve that entire leg.
        expect(links.neighbors(shells[0].id)).toContain(hip + i);
        expect(links.neighbors(hip + i)).toContain(0);
        const cut = revised.find((c) => c.section === section)!;
        const loss = segmentBodySurfaces(body, [section], revised);
        expect(loss.capTriangles).toBe(0);
        expect(selectsExactly(body, mesh, cut, shells)).toBe(true);
        const triangles = shells.flatMap((s) => s.triangles);
        expect(loss.removedTriangles).toBe(triangles.length);
        const single = new StripEdits(mesh);
        expect(single.remove(triangles)).toBe(true);
        expect(both.remove(triangles)).toBe(true);
        expect(surfaceDigest(loss.surfaces)).toBe(
          surfaceDigest(single.apply(body)),
        );
        expect(createSectionGeometryCheck(body)(cut)).toEqual([]);
      }
      const loss = segmentBodySurfaces(body, flank, revised);
      expect(surfaceDigest(loss.surfaces)).toBe(
        surfaceDigest(both.apply(body)),
      );
      expect(surfaceDigest(body)).toBe(before);
    }
  },
  180000,
);

itWithModels(
  'retains the original quad cuts for incomplete, duplicate or displaced gun roots',
  async () => {
    const pick = await print();
    const {
      strip: { surfaces: body },
      paired,
    } = pick.board;
    const { refined } = galleryCutPlan(body, pick.geometry);
    const [a, b, c] = paired;
    for (const invalid of [
      [a, b],
      [a, a, c],
      [a, b, { ...c, rear: true }],
      [
        a,
        b,
        {
          ...c,
          center: [c.center[0], c.center[1] + 0.1, c.center[2]] as const,
        },
      ],
      [a, b, { ...c, axis: undefined }],
    ])
      expect(registerQuadRackDamage(body, refined, invalid, C.QUAD)).toBe(
        refined,
      );
  },
  60000,
);
