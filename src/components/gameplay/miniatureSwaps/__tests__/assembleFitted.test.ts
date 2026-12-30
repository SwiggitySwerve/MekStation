/** @spec docs/miniature-weapon-mounts.md */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IMiniatureSurface } from '../../miniatureAssets/format';
import type { IFittedWeapon, IWeaponFit } from '../fitWeapons';

import { tri } from '../../miniatureAssets/__tests__/triangle.test-support';
import { applyFrame, type FrameVec3 } from '../../miniatureHierarchy/frames';
import {
  omittedSectionsForLocations,
  SectionId,
} from '../../miniatureHierarchy/sectionHierarchy';
import { unarmedBodyCuts } from '../../miniatureHierarchy/unarmedBodyCuts';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { assembleFitted } from '../assembleFitted';
import {
  bodySurfaces,
  drawnWeapons,
  shapeOf,
  weaponSurfaces,
} from './weaponFiles.test-support';

const assetId = 'marauder-original';
const id = 'ppc-torso-collar';
const frame = {
  origin: [10, 20, 30] as const,
  forward: [1, 0, 0] as const,
  up: [0, 0, 1] as const,
  scale: 2,
};
const weapon = (location: MechLocation): IFittedWeapon => ({
  mount: {
    instanceId: location,
    equipmentId: 'ppc',
    name: 'PPC',
    location,
  },
  seat: {
    id: location,
    location,
    style: 'ppc.s2',
    face: 'front',
    origin: frame.origin,
    fits: [],
  },
  shape: shapeOf(id),
  frame,
  options: [shapeOf(id)],
});
const fit = (...locations: MechLocation[]): IWeaponFit => ({
  weapons: locations.map(weapon),
  leftOff: [],
});
const shapes = new Map([[id, weaponSurfaces(id)]]);
const one = drawnWeapons(
  weaponSurfaces(id).map((skin) => ({ material: skin.material, skin })),
);
const draw = (
  f: IWeaponFit,
  omittedSections?: readonly SectionId[],
  body: readonly IMiniatureSurface[] = bodySurfaces(),
) =>
  assembleFitted({
    assetId,
    bodySurfaces: body,
    fit: f,
    shapes,
    omittedSections,
  });
const groups = (parts: ReturnType<typeof draw>) =>
  parts.filter((p) => p.material === M.Weapon).map((p) => p.group);

it('stands a weapon where its frame says, turned and sized', () => {
  const part = draw(fit(MechLocation.LEFT_ARM)).find(
    (p) => p.material === M.Weapon,
  )!;
  expect(part.assetId).toBe(assetId);
  const { positions, normals } = part.skin!;
  const corner = (i: number) =>
    [0, 1, 2].map((d) => positions[3 * i + d] * part.size[d] + part.center[d]);
  const [source] = weaponSurfaces(id);
  for (const i of [0, 1, 2]) {
    const want = applyFrame(frame, [
      ...source.positions.slice(3 * i, 3 * i + 3),
    ] as unknown as FrameVec3);
    corner(i).forEach((v, d) => expect(v).toBeCloseTo(want[d], 3));
  }
  // A direction turns with the frame. It neither moves nor grows.
  expect([...normals.slice(0, 3)]).toEqual([0, 0, 1]);
});

it('turns with the torso, unless it hangs on a leg', () => {
  expect(groups(draw(fit(MechLocation.LEFT_ARM)))).toEqual([G.Upper]);
  expect(groups(draw(fit(MechLocation.CENTER_TORSO)))).toEqual([G.Upper]);
  expect(groups(draw(fit(MechLocation.RIGHT_LEG)))).toEqual([G.Lower]);
  expect(groups(draw(fit(MechLocation.FRONT_LEFT_LEG)))).toEqual([G.Lower]);
});

it('stays in the one group of a body which does not turn', () => {
  const fixed = [tri(G.Lower, M.Armor, 0)];
  expect(groups(draw(fit(MechLocation.LEFT_ARM), undefined, fixed))).toEqual([
    G.Lower,
  ]);
});

it('leaves the loaded surfaces as they are', () => {
  const body = bodySurfaces();
  const before = [bodySurfaces(), weaponSurfaces(id)];
  draw(fit(MechLocation.LEFT_ARM), undefined, body);
  expect([body, shapes.get(id)]).toEqual(before);
});

it('takes the weapons of a lost location off, with all that hangs on it', () => {
  const all = fit(
    MechLocation.LEFT_ARM,
    MechLocation.LEFT_TORSO,
    MechLocation.RIGHT_ARM,
    MechLocation.HEAD,
    MechLocation.LEFT_LEG,
  );
  const left = (lost: string) =>
    drawnWeapons(draw(all, omittedSectionsForLocations([lost]))) / one;
  expect(drawnWeapons(draw(all)) / one).toBe(5);
  expect(left('left_arm')).toBe(4);
  expect(left('left_torso')).toBe(3);
  expect(left('head')).toBe(4);
  expect(left('left_leg')).toBe(4);
});

it('cuts the body with its own cuts', () => {
  const { lo, hi } = unarmedBodyCuts(assetId)!.find(
    (c) => c.section === SectionId.LEFT_UPPER_ARM,
  )!.bounds!;
  const [x, y, z] = lo.map((v, d) => (v + hi[d]) / 2);
  const shell = (material: M, height: number): IMiniatureSurface => ({
    ...tri(G.Upper, material, 0),
    positions: new Float32Array(
      [0, 0, 0, 0.1, 0, 0, 0, 0.1, 0].map((v, i) => v + [x, y, height][i % 3]),
    ),
  });
  // Both hang as far left. A plain plane would take the one below as well.
  const body = [...bodySurfaces(), shell(M.Trim, z), shell(M.Frame, 0)];
  const parts = draw(fit(), omittedSectionsForLocations(['left_arm']), body);
  const drawn = parts
    .filter((p) => p.skin!.indices.length)
    .map((p) => p.material);
  expect(drawn).toContain(M.Frame);
  expect(drawn).not.toContain(M.Trim);
});

it('refuses to draw a model with a weapon missing', () => {
  expect(() =>
    assembleFitted({
      assetId,
      bodySurfaces: bodySurfaces(),
      fit: fit(MechLocation.LEFT_ARM),
      shapes: new Map(),
    }),
  ).toThrow(id);
});
