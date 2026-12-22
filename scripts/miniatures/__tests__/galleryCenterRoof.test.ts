/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  BoxGeometry,
  ExtrudeGeometry,
  Path,
  Shape,
  type BufferGeometry,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { SECTION_TREE } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry } from '../gallery/types';

import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { galleryEyes, stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function part(
  g: BufferGeometry,
  material = M.Armor,
  group = G.Upper,
): IMiniatureSurface {
  const b = g.index ? g.toNonIndexed() : g;
  const positions = Float32Array.from(b.getAttribute('position').array);
  return {
    group,
    material,
    positions,
    normals: Float32Array.from(b.getAttribute('normal').array),
    indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i),
  };
}

// A separate perforated strip slots halfway into a solid backing. Change
// one feature at a time while keeping the bore count and support ray valid.
function armor({ x = 0, eyeY = 8, width = 17 } = {}) {
  const shape = new Shape();
  shape.moveTo(-4, -1);
  shape.lineTo(4, -1);
  shape.lineTo(4, 1);
  shape.lineTo(-4, 1);
  shape.closePath();
  for (const offset of [-3, -1, 1, 3]) {
    const p = new Path();
    p.absarc(offset, 0, 0.6, 0, 2 * Math.PI, true);
    shape.holes.push(p);
  }
  const rack = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false })
    .rotateX(-Math.PI / 2)
    .translate(x, -0.5, 43);
  return [
    part(new BoxGeometry(10, 8, 24).translate(0, 0, 12), M.Armor, G.Lower),
    part(new BoxGeometry(width, 7, 25).translate(0, -3.5, 36.5)),
    part(new BoxGeometry(4, 1, 1).translate(0, eyeY, 35), M.Eye),
    part(rack),
  ];
}

const geometry: IGalleryGeometry = {
  configuration: C.BIPED,
  sections: SECTION_TREE.map((s) => s.id),
  waist: 50,
  rigid: false,
  cockpit: [0, 15, 70, 6, 3],
};
const weapon = {
  instanceId: 'one',
  equipmentId: 'SRM 4',
  name: 'SRM 4',
  location: L.CENTER_TORSO,
};

describe('center torso rack above the cockpit', () => {
  it('removes just the centered insert and retains the original roof', () => {
    const original = armor();
    const { removals, surfaces } = stripGalleryWeapons(original, geometry, [
      weapon,
    ]);
    expect(removals).toHaveLength(1);
    expect(removals[0].face?.wells).toHaveLength(4);
    expect(surfaceDigest(surfaces)).toEqual(
      surfaceDigest(original.slice(0, -1)),
    );
  });

  it.each([{ x: 4.1 }, { eyeY: 0 }, { width: 7 }])(
    'keeps a rack that lacks a centered casing behind the cockpit %o',
    (change) => {
      const original = armor(change);
      expect(stripGalleryWeapons(original, geometry, [weapon]).surfaces).toBe(
        original,
      );
    },
  );

  it.each([L.HEAD, L.LEFT_TORSO])(
    'keeps the roof when a %s rack competes for the same pattern',
    (location) => {
      const original = armor();
      const result = stripGalleryWeapons(original, geometry, [
        weapon,
        { ...weapon, instanceId: 'rival', location },
      ]);
      expect(result.surfaces).toBe(original);
    },
  );

  for (const [id, model, mouths] of [
    ['bruin-unknown', 'bruin-standard', 10],
    ['nyx-nx-80', 'nyx-nx-80c', 4],
  ] as const) {
    itWithModels(
      'preserves the casing and paired original roof openings on ' + model,
      async () => {
        // Preserve the four-mouth 80C regression when the lance-equipped
        // Nyx 90 wins the full gallery selection.
        const choice = await galleryPrintFixture(
          id,
          C.BIPED,
          id === 'nyx-nx-80' ? model : undefined,
        )();
        expect(choice.asset.id).toBe(model);
        for (const { original, strip, paired } of [
          choice.studio,
          choice.board,
        ]) {
          const root = paired.find((r) => r.location === L.CENTER_TORSO);
          expect(root).toMatchObject({
            kind: 'shell',
            openings: mouths,
            capTriangles: 0,
          });
          expect(root!.face!.wells).toHaveLength(mouths);
          const [x, y, z] = root!.center;
          const { eye } = galleryEyes(original, G.Upper);
          expect(z).toBeGreaterThan(eye.hi[2]);
          expect(y).toBeLessThan(eye.lo[1]);
          expect(Math.abs(x)).toBeLessThan(0.1);
          const glass = (s: typeof original) =>
            surfaceDigest(s.filter((p) => p.material === M.Eye));
          expect(glass(strip.surfaces)).toEqual(glass(original));
          const bare = stripMesh(strip.surfaces, G.Upper);
          expect(frontFace(bare, undefined, x, z, 1).depth).toBeCloseTo(y, 4);
          expect(strip.warnings.some((s) => s.includes('Center Torso'))).toBe(
            false,
          );
        }
      },
      90000,
    );
  }
});
