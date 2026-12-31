/**
 * Synthetic files for the bodies and weapons which MekStation models itself.
 * The model files are not in git, so no test here may need them. Each weapon
 * has a triangle count of its own, which tells what was drawn.
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IMiniatureSurface } from '../../miniatureAssets/format';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
import type { IBodyPoints, IWeaponShape } from '../fittings';
import type { IFittedWeapon, ShapeChoices } from '../fitWeapons';

import { tri } from '../../miniatureAssets/__tests__/triangle.test-support';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { unarmedBodyCuts } from '../../miniatureHierarchy/unarmedBodyCuts';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { WEAPON_FITTINGS } from '../fittings';
import { fitWeapons } from '../fitWeapons';
import marauder from '../points/marauder-original.json';

/** Two loose triangles: legs below, torso above. */
export const bodySurfaces = (): readonly IMiniatureSurface[] => [
  tri(G.Lower, M.Armor, 0),
  tri(G.Upper, M.Armor, 0),
];

/** A body with two loose pieces out to the left: trim inside the cut of the
 * upper arm, frame below it. A plain plane would take both. */
export function bodyWithArm(id: string): readonly IMiniatureSurface[] {
  const { lo, hi } = unarmedBodyCuts(id)!.find(
    (c) => c.section === SectionId.LEFT_UPPER_ARM,
  )!.bounds!;
  const [x, y, z] = lo.map((v, d) => (v + hi[d]) / 2);
  const shell = (material: M, height: number): IMiniatureSurface => ({
    ...tri(G.Upper, material, 0),
    positions: new Float32Array(
      [0, 0, 0, 0.1, 0, 0, 0, 0.1, 0].map((v, i) => v + [x, y, height][i % 3]),
    ),
  });
  return [...bodySurfaces(), shell(M.Trim, z), shell(M.Frame, 0)];
}

export function shapeOf(id: string): IWeaponShape {
  const found = WEAPON_FITTINGS.shapes.find((s) => s.id === id);
  if (!found) throw Error('No shape ' + id);
  return found;
}

/** Its place in the manifest plus one: unlike any other shape's. */
export const trianglesOf = (id: string): number =>
  WEAPON_FITTINGS.shapes.indexOf(shapeOf(id)) + 1;

/** As a weapon file is: everything in the lower group. */
export function weaponSurfaces(id: string): readonly IMiniatureSurface[] {
  const one = tri(G.Lower, M.Weapon, 0);
  const count = trianglesOf(id);
  return [
    {
      ...one,
      indices: new Uint32Array(3 * count).map((_, i) => i % 3),
    },
  ];
}

/** The triangles of the weapons in a drawn model. */
export const drawnWeapons = (
  parts:
    | readonly { material: M; skin?: { indices: ArrayLike<number> } }[]
    | undefined,
): number =>
  (parts ?? [])
    .filter((p) => p.material === M.Weapon)
    .reduce((n, p) => n + p.skin!.indices.length / 3, 0);

export const weaponTriangles = (...ids: readonly string[]): number =>
  ids.reduce((n, id) => n + trianglesOf(id), 0);

/** The game loads these when it draws the body. */
export const MARAUDER_SEATS = (marauder as unknown as IBodyPoints).seats;

/** What the data draws on a Marauder for this loadout, weapon by weapon. */
export const fitted = (
  loadout: readonly IMiniatureMount[],
  choices?: ShapeChoices,
): readonly IFittedWeapon[] =>
  fitWeapons(MARAUDER_SEATS, loadout, 75, choices).weapons;

export const gun = (
  name: string,
  equipmentId: string,
  location: MechLocation,
): IMiniatureMount => ({
  instanceId: equipmentId + ':' + location,
  equipmentId,
  name,
  location,
});
const { LEFT_ARM, RIGHT_ARM, RIGHT_TORSO } = MechLocation;
export const MAD_3R = [
  gun('PPC', 'ppc', LEFT_ARM),
  gun('Medium Laser', 'medium-laser', LEFT_ARM),
  gun('PPC', 'ppc', RIGHT_ARM),
  gun('Medium Laser', 'medium-laser', RIGHT_ARM),
  gun('AC/5', 'ac-5', RIGHT_TORSO),
];
/** No weapon model comes near it, so no body shows it. */
export const UNMODELLED = gun('Long Tom', 'long-tom', LEFT_ARM);

/** Another shape than the usual one for the right arm's PPC. */
export function otherPpc() {
  const weapon = fitted(MAD_3R).find(
    ({ mount }) => mount.name === 'PPC' && mount.location === RIGHT_ARM,
  )!;
  const shape = weapon.options.find((s) => s !== weapon.shape)!;
  return { seatId: weapon.seat.id, shapeId: shape.id };
}
export const shapeIds = (weapons: readonly IFittedWeapon[]) =>
  weapons.map((w) => w.shape.id);
