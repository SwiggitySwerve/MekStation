/**
 * Tabletop mech kit building blocks: part types and the list builder.
 * Pure data; see mechKit.ts for the figure builder.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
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
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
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

export interface IHumanoidFrame {
  readonly torso: Vec3;
  readonly torsoZ: number;
  readonly head: Vec3;
  readonly headZ: number;
  readonly shoulder: Vec3 | null;
  readonly forearm: Vec3;
  readonly armX: number;
  readonly legX: number;
}

/** Arm swing against the stride: the right arm leads, the left trails. */
const ARM_SWING = { l: -2, r: 2 } as const;
const ARM_PITCH = { l: 10, r: -14 } as const;
const FOREARM_REACH = 2.5;

export interface IArmPose {
  readonly forearm: Vec3;
  readonly forearmSize: Vec3;
  readonly hand: Vec3;
  readonly pitch: number;
}

/**
 * One owner for where each forearm and hand hangs, so held weapons follow
 * the swing. Right-hand x is positive.
 */
export function armPose(f: IHumanoidFrame, side: 'l' | 'r'): IArmPose {
  const sh = f.shoulder?.[2] ?? 0;
  const shoulderZ = shoulderHeight(f);
  const len = f.forearm[2] + FOREARM_REACH;
  const x = side === 'l' ? -f.armX : f.armX;
  // Gun-nacelle forearms run fore and aft; tilting them would lift the muzzle.
  const nacelle = f.forearm[1] > f.forearm[2];
  const pitch = nacelle ? 0 : ARM_PITCH[side];
  const a = (pitch * Math.PI) / 180;
  const y = 1 + ARM_SWING[side];
  const z = shoulderZ - sh / 2 - len / 2 + 0.5;
  // Bottom of the forearm after its tilt, then the fist just below it.
  const by = y - (len / 2) * Math.sin(a);
  const bz = z - (len / 2) * Math.cos(a);
  return {
    forearm: [x, y, z],
    forearmSize: [f.forearm[0], f.forearm[1], len],
    hand: [x, by + 0.6, bz - 1.2],
    pitch,
  };
}

export function shoulderHeight(f: IHumanoidFrame): number {
  return f.torsoZ + f.torso[2] / 2 - (f.shoulder?.[2] ?? 0) / 2 + 1;
}
