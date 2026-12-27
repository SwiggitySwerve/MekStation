/**
 * Tabletop mech kit building blocks: part types and the list builder.
 * Pure data.
 */

import type {
  MiniatureKit,
  MiniatureProfile,
} from '@/components/gameplay/sprites/mechMiniatureProfiles';
import type { ChassisArchetype } from '@/types/gameplay';

import type { SectionId } from '../miniatureHierarchy/sectionHierarchy';

/** Paint slot a part is shaded with. */
export enum MechPartMaterial {
  Armor = 'armor',
  Trim = 'trim',
  Frame = 'frame',
  Helmet = 'helmet',
  Eye = 'eye',
  Weapon = 'weapon',
  /** Unshaded highlight that makes the lit visor read as glass. */
  Glint = 'glint',
}

/** Upper parts turn with torso twist; lower parts follow the legs. */
export enum MechPartGroup {
  Lower = 'lower',
  Upper = 'upper',
}

export type Vec3 = readonly [number, number, number];

/** Indexed surface, with the ground transform's Y reflection accounted for
 * in triangle winding. Normals are unit vectors in the part's local frame.
 */
export interface IPartMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

export interface IMechPart {
  /** Sculpted vertices use fractions of the part's box relative to its
   * centre, so the immutable mesh survives uniform game-board scaling. */
  readonly skin?: IPartMesh;
  /** Set only for validated converted surfaces, never gameplay identity. */
  readonly assetId?: string;
  /** Anatomical section owning this part for disclosed section-loss filtering. */
  readonly section?: SectionId;
  readonly id: string;
  readonly material: MechPartMaterial;
  readonly group: MechPartGroup;
  /** Box centre in model space. */
  readonly center: Vec3;
  /** Width (x), depth (y), height (z). */
  readonly size: Vec3;
  /** Chamfer on vertical and top edges. */
  readonly bevel: number;
  /** Tilt about the part's own x axis, degrees; positive tips the top forward. */
  readonly pitch?: number;
  /** Tilt about the part's own y axis after pitch; positive tips the top right. */
  readonly roll?: number;
  /** Turn about the vertical after pitch and roll; positive swings the rear right. */
  readonly yaw?: number;
}

/** Optional part tilt; `pair` mirrors roll and yaw onto the left side. */
export interface IPartTilt {
  readonly pitch?: number;
  readonly roll?: number;
  readonly yaw?: number;
}

export interface IMechModelInput {
  readonly profile: MiniatureProfile;
  readonly kit: MiniatureKit;
  readonly archetype: ChassisArchetype;
  /** Uniform size multiplier from the weight owner. */
  readonly scale: number;
}

export class PartList {
  readonly parts: IMechPart[] = [];

  add(
    id: string,
    material: MechPartMaterial,
    group: MechPartGroup,
    center: Vec3,
    size: Vec3,
    bevel = 1,
    tilt?: number | IPartTilt,
  ): this {
    const t: IPartTilt =
      typeof tilt === 'number' ? { pitch: tilt } : (tilt ?? {});
    this.parts.push({ id, material, group, center, size, bevel, ...t });
    return this;
  }

  /** Mirrored left/right pair; `center[0]` is the right-hand offset. */
  pair(
    id: string,
    material: MechPartMaterial,
    group: MechPartGroup,
    center: Vec3,
    size: Vec3,
    bevel = 1,
    tilt?: number | IPartTilt,
  ): this {
    const [x, y, z] = center;
    const t: IPartTilt =
      typeof tilt === 'number' ? { pitch: tilt } : (tilt ?? {});
    const mirrored: IPartTilt = {
      ...t,
      ...(t.roll ? { roll: -t.roll } : {}),
      ...(t.yaw ? { yaw: -t.yaw } : {}),
    };
    this.add(`${id}-l`, material, group, [-x, y, z], size, bevel, mirrored);
    return this.add(`${id}-r`, material, group, [x, y, z], size, bevel, t);
  }
}
