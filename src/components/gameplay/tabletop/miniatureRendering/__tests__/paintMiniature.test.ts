/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { GameSide } from '@/types/gameplay';

import { projectTabletopVertex } from '../../../HexMapDisplay/tabletopProjection';
import { miniaturePalette } from '../../../sprites/mechMiniatureProfiles';
import {
  MechPartGroup,
  MechPartMaterial as M,
  type IMechPart,
  type Vec3,
} from '../../mechKitParts';
import { MechPosture, placeOnGround } from '../../mechMeshGround';
import { mechMaterialPalette } from '../../mechPalette';
import { finishSurfaces } from '../finishSurfaces';
import { paintMiniature } from '../paintMiniature';

function plate(
  id: string,
  center: Vec3,
  size: Vec3,
  material = M.Armor,
): IMechPart {
  return { id, center, size, material, bevel: 0, group: MechPartGroup.Upper };
}
const paints = mechMaterialPalette(
  miniaturePalette({
    side: GameSide.Player,
    isDestroyed: false,
    hasTintOverride: false,
  }),
);
const pose = { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing };
const draw = (parts: readonly IMechPart[], facing = 0) =>
  paintMiniature(
    placeOnGround(
      parts,
      { ...pose, headingSteps: facing },
      projectTabletopVertex,
    ),
    paints,
    5,
  );
const pixel = (image: ReturnType<typeof draw>, x: number, y: number) => {
  const i =
    (Math.floor((y - image.y) * image.density) * image.width +
      Math.floor((x - image.x) * image.density)) *
    4;
  return [...image.rgba.subarray(i, i + 4)];
};
const luma = (p: number[]) => p[0] * 0.21 + p[1] * 0.72 + p[2] * 0.07;

it('rolls light continuously across a curved pauldron at a fixed height', () => {
  const b = draw([plate('shoulder-r', [0, 0, 10], [14, 12, 16])]);
  const strip = Array.from({ length: 57 }, (_, i) =>
    Math.round(luma(pixel(b, (i - 28) / 5, -4))),
  );
  expect(new Set(strip).size).toBeGreaterThan(18);
  expect(strip[6]).toBeGreaterThan(strip[50] + 20);
});

it('shades a receiver behind a left-hand caster even where the caster does not cover it', () => {
  const base = plate('hull', [0, 0, 1], [32, 28, 2]);
  const fin = plate('fin', [-4, -2, 7], [4, 6, 10], M.Frame);
  const open = draw([base]);
  const cast = draw([base, fin]);
  // Model +y is north. The key light comes from upper left; shadow falls right, away from camera.
  const at = (x: number, y: number) => {
    const p = projectTabletopVertex(x, y, 2, 0);
    return luma(pixel(open, p.x, p.y)) - luma(pixel(cast, p.x, p.y));
  };
  expect(at(1, -1)).toBeGreaterThan(23);
  expect(Math.abs(at(-12, -1))).toBeLessThan(5);
  expect(Math.abs(at(11, 4))).toBeLessThan(5);
});
it.each([1, 1.25, 1.5, 1.75, 2, 2.25])(
  'lights the walls of a block without stripes of their own shadow at heading %s',
  (facing) => {
    const block = draw([plate('hull', [0, 0, 20], [24, 24, 40])], facing);
    const at = (x: number, y: number) => luma(pixel(block, x, y));
    // Below the rounded top edge, light may only rise or fall. A pixel that
    // is brighter or darker than both its neighbours belongs to a stripe.
    const kink = (before: number, here: number, after: number) =>
      (here - before) * (here - after) > 0
        ? Math.min(Math.abs(here - before), Math.abs(here - after))
        : 0;
    let worst = 0;
    for (let x = -8; x <= 8; x += 0.2) {
      for (let y = -10; y <= 0; y += 0.2) {
        const here = at(x, y);
        worst = Math.max(
          worst,
          kink(at(x, y - 0.2), here, at(x, y + 0.2)),
          kink(at(x - 0.2, y), here, at(x + 0.2, y)),
        );
      }
    }
    expect(worst).toBeLessThan(2);
  },
);
it('uses per-pixel depth for crossing bars independently of input order and preserves transparent gaps', () => {
  const arm = plate('upper', [0, 0, 12], [16, 5, 3], M.Helmet);
  const chest = plate('lower', [0, 0, 9], [5, 16, 3], M.Frame);
  const a = draw([arm, chest]),
    b = draw([chest, arm]);
  expect(Buffer.compare(Buffer.from(a.rgba), Buffer.from(b.rgba))).toBe(0);
  expect(pixel(a, 0, -8)[3]).toBe(255);
  expect(pixel(a, 7, -1)[3]).toBe(0);
  expect(luma(pixel(a, 0, -8))).toBeGreaterThan(luma(pixel(a, 0, -2)) + 28);
});
it('retains fractional headings and does not mutate the authored fit when cutting visual edges', () => {
  const flat = plate('pauldron', [-7, 2, 10], [8, 9, 5]);
  const finished = finishSurfaces([flat]);
  expect(finished[0].bevel).toBeGreaterThan(0);
  expect(finished[0].center).toEqual(flat.center);
  expect(finished[0].size).toEqual(flat.size);
  expect(flat.bevel).toBe(0);
  const x = (v: number) => draw(finished, v).x;
  expect(x(0.42)).not.toEqual(x(0));
  expect(x(0.42)).not.toEqual(x(1));
});
