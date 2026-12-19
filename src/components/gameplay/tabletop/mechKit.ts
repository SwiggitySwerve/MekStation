/**
 * Tabletop mech kit — original, chunky procedural robots built from bevelled
 * boxes. Pure data: no projection, palette or React.
 *
 * Model space: x to the model's right, y forward along its heading, z up,
 * in map world units (hex radius 40). Feet rest on z = 0 at the origin.
 * Figures stand in a slight bent step: left leg forward, right leg back.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 */

import { MiniatureProfile } from '@/components/gameplay/sprites/mechMiniatureProfiles';

import { addProfileKit } from './mechKitAccessories';
import {
  armPose,
  MechPartGroup,
  MechPartMaterial,
  PartList,
  shoulderHeight,
  type IHumanoidFrame,
  type IMechModelInput,
  type IMechPart,
  type Vec3,
} from './mechKitParts';

export {
  MechPartGroup,
  MechPartMaterial,
  type IMechModelInput,
  type IMechPart,
  type Vec3,
} from './mechKitParts';

const { Armor, Trim, Frame, Helmet, Eye, Weapon, Glint } = MechPartMaterial;
const { Lower, Upper } = MechPartGroup;

const FRAMES: Record<MiniatureProfile, IHumanoidFrame> = {
  [MiniatureProfile.Scout]: {
    torso: [15, 11, 10],
    torsoZ: 26,
    head: [11, 10, 7.5],
    headZ: 35,
    shoulder: [5, 6, 5],
    forearm: [4.5, 5.5, 7],
    armX: 10.5,
    legX: 4.8,
  },
  [MiniatureProfile.Strider]: {
    torso: [20, 16, 10],
    torsoZ: 28,
    head: [10, 10, 3],
    headZ: 34.5,
    shoulder: null,
    forearm: [0, 0, 0],
    armX: 0,
    legX: 5.5,
  },
  [MiniatureProfile.Trooper]: {
    torso: [17, 12, 11],
    torsoZ: 26,
    head: [11, 10, 7.5],
    headZ: 35.5,
    shoulder: [6, 7, 6],
    forearm: [5.5, 6.5, 7],
    armX: 12,
    legX: 5.5,
  },
  [MiniatureProfile.Brawler]: {
    torso: [21, 14, 12],
    torsoZ: 26.5,
    head: [10, 9.5, 7],
    headZ: 36,
    shoulder: [8, 9, 7],
    forearm: [7.5, 8, 9],
    armX: 14.5,
    legX: 6.3,
  },
  [MiniatureProfile.Gunship]: {
    torso: [24, 14, 9],
    torsoZ: 25.5,
    head: [10, 9, 5],
    headZ: 32.5,
    shoulder: [6, 8, 4],
    forearm: [6, 15, 5],
    armX: 14.5,
    legX: 6,
  },
  [MiniatureProfile.MissileCarrier]: {
    torso: [19, 13, 10],
    torsoZ: 26,
    head: [9, 9, 5],
    headZ: 32.5,
    shoulder: [5, 6, 4],
    forearm: [5, 6, 6],
    armX: 11.5,
    legX: 5.8,
  },
  [MiniatureProfile.Juggernaut]: {
    torso: [24, 16, 13],
    torsoZ: 27,
    head: [11, 10, 7],
    headZ: 37.5,
    shoulder: [9, 10, 8],
    forearm: [7, 8, 9],
    armX: 16.5,
    legX: 6.8,
  },
};

/** Strider bird-leg step. */
const STEP_FORWARD = 2.2;
const STEP_BACK = -1.8;
const HIP_Z = 20;
const KNEE_Z = 11;
const ANKLE_Z = 3;
/** Walking stride: the left foot leads, the right pushes off behind. */
const STRIDE = { l: 3.4, r: -2.8 } as const;
/** Knee y: ahead of the hip on the lead leg, just behind it on the rear. */
const KNEE_Y = { l: 2.1, r: -0.4 } as const;
/** Forward lean of the upper body about the torso centre, degrees. */
const LEAN = 5;
/** Upper body settles back over the hips so the lean stays in its footprint. */
const LEAN_SETBACK = 0.4;
/** The walker settles into its stride: knees give, the body drops a touch. */
const STRIDE_SETTLE = 0.5;

const deg = (rad: number): number => (rad * 180) / Math.PI;

/** Reverse-knee bird legs for the armless strider. */
function addBirdLegs(list: PartList, f: IHumanoidFrame): void {
  for (const [side, dir, step] of [
    ['l', -1, STEP_FORWARD],
    ['r', 1, STEP_BACK],
  ] as const) {
    const x = f.legX * dir;
    list
      .add(`foot-${side}`, Frame, Lower, [x, step + 1.2, 1.5], [6.5, 9, 3], 1)
      .add(
        `shin-${side}`,
        Frame,
        Lower,
        [x, step + 1.5, 7.5],
        [5, 5, 9],
        1,
        -14,
      )
      .add(`knee-${side}`, Trim, Lower, [x, step + 3.2, 11], [5.5, 2, 3.5], 0)
      .add(
        `thigh-${side}`,
        Armor,
        Lower,
        [x, step * 0.5 - 1.5, 16],
        [6.5, 6.5, 7],
        1.4,
        22,
      );
  }
  list.add('pelvis', Frame, Lower, [0, 0, HIP_Z], [f.legX * 2 + 4, 8, 4], 1);
}

/**
 * Mid-stride legs: each thigh runs hip to knee and each shin knee to ankle,
 * tilted along its own segment, so the lead leg reaches and the rear leg
 * pushes off.
 */
function addWalkingLegs(list: PartList, f: IHumanoidFrame): void {
  for (const [side, dir] of [
    ['l', -1],
    ['r', 1],
  ] as const) {
    const x = f.legX * dir;
    const step = STRIDE[side];
    const kneeY = KNEE_Y[side];
    const thighPitch = deg(Math.atan2(0 - kneeY, HIP_Z - KNEE_Z));
    const shinPitch = deg(Math.atan2(kneeY - step, KNEE_Z - ANKLE_Z));
    list
      .add(`foot-${side}`, Frame, Lower, [x, step + 1.2, 1.5], [6.5, 9, 3], 1)
      .add(
        `shin-${side}`,
        Frame,
        Lower,
        [x, (kneeY + step) / 2, (KNEE_Z + ANKLE_Z) / 2 + 0.5],
        [5, 5, 9],
        1,
        shinPitch,
      )
      .add(
        `knee-${side}`,
        Trim,
        Lower,
        [x, kneeY + 2.6, KNEE_Z],
        [5.5, 2, 3.5],
        0,
      )
      .add(
        `thigh-${side}`,
        Armor,
        Lower,
        [x, kneeY / 2, (HIP_Z + KNEE_Z) / 2 + 0.5],
        [6.5, 6.5, 7],
        1.4,
        thighPitch,
      );
  }
  list.add('pelvis', Frame, Lower, [0, 0, HIP_Z], [f.legX * 2 + 4, 8, 4], 1);
}

/**
 * Chunky face: an armour brow hoods a wide dark visor, the lit eye sits in
 * it with a bright off-centre glint, and a helmet jaw juts below.
 */
function addFace(
  list: PartList,
  front: number,
  z: number,
  w: number,
  h: number,
  hood: { readonly width: number; readonly top: number } | null,
): void {
  const eyeW = w * 0.8;
  const eyeH = h * 0.6;
  list
    .add('visor', Weapon, Upper, [0, front + 0.4, z], [w, 1, h], 0.3)
    .add('eye', Eye, Upper, [0, front + 1.1, z], [eyeW, 0.6, eyeH], 0.15)
    .add(
      'glint',
      Glint,
      Upper,
      [-eyeW * 0.26, front + 1.35, z + eyeH * 0.12],
      [Math.max(1.2, eyeW * 0.2), 0.3, Math.max(1, eyeH * 0.45)],
      0,
    );
  if (!hood) return;
  list
    .add(
      'brow',
      Armor,
      Upper,
      [0, front - 0.7, Math.min(z + h / 2 + 0.5, hood.top - 0.7)],
      [hood.width, 2.4, 1.4],
      0.4,
    )
    .add(
      'jaw',
      Helmet,
      Upper,
      [0, front - 0.6, z - h / 2 - 1.1],
      [hood.width * 0.72, 3, 2.2],
      0.8,
    );
}

function addHumanoidUpper(
  list: PartList,
  f: IHumanoidFrame,
  pod: boolean,
): void {
  const [tw, td, th] = f.torso;
  const [hw, hd, hh] = f.head;
  list.add('torso', Armor, Upper, [0, 0, f.torsoZ], f.torso, 2.6);
  if (pod) {
    // Armless pod: the visor slit sits on the hull front, no head block.
    addFace(list, td / 2, f.torsoZ + 1, 13, 4, null);
    return;
  }
  const headY = 1;
  const visorH = Math.max(3, hh * 0.44);
  list
    .add(
      'chest',
      Trim,
      Upper,
      [0, td / 2 + 0.4, f.torsoZ + 0.5],
      [tw * 0.56, 1.6, th * 0.46],
      0.4,
    )
    .add(
      'backpack',
      Frame,
      Upper,
      [0, -td / 2 - 1.6, f.torsoZ + 0.5],
      [tw * 0.62, 4, th * 0.78],
      1.2,
    )
    .add('head', Helmet, Upper, [0, headY, f.headZ], f.head, 2.2);
  addFace(list, headY + hd / 2, f.headZ + 0.5, hw * 0.88, visorH, {
    width: hw * 0.96,
    top: f.headZ + hh / 2,
  });
  if (!f.shoulder) return;
  list.pair(
    'shoulder',
    Armor,
    Upper,
    [f.armX, 0, shoulderHeight(f)],
    f.shoulder,
    1.6,
  );
  for (const side of ['l', 'r'] as const) {
    const arm = armPose(f, side);
    list
      .add(
        `forearm-${side}`,
        Frame,
        Upper,
        arm.forearm,
        arm.forearmSize,
        1.2,
        arm.pitch,
      )
      .add(
        `hand-${side}`,
        Weapon,
        Upper,
        arm.hand,
        [f.forearm[0] * 0.8, 5, 3.4],
        0.8,
        arm.pitch,
      );
  }
}

/** Tip every upper-body part forward about `pivotZ` as one rigid body. */
function leanUpperBody(
  parts: readonly IMechPart[],
  pivotZ: number,
): IMechPart[] {
  const a = (LEAN * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return parts.map((p) => {
    if (p.group !== Upper) return p;
    const [x, y, z] = p.center;
    const dz = z - pivotZ;
    return {
      ...p,
      center: [
        x,
        y * c + dz * s - LEAN_SETBACK,
        pivotZ - y * s + dz * c - STRIDE_SETTLE,
      ] as Vec3,
      pitch: (p.pitch ?? 0) + LEAN,
    };
  });
}

function addQuad(list: PartList, profile: MiniatureProfile): void {
  for (const [x, y] of [
    [-7, 9],
    [7, 9],
    [-7, -9],
    [7, -9],
  ] as const) {
    const id = `${x < 0 ? 'l' : 'r'}${y > 0 ? 'f' : 'b'}`;
    list
      .add(`foot-${id}`, Frame, Lower, [x, y + 1, 1.5], [6, 7, 3], 1)
      .add(`shin-${id}`, Frame, Lower, [x, y, 7], [4.5, 4.5, 8], 0.8)
      .add(`thigh-${id}`, Armor, Lower, [x * 1.1, y, 13], [5.5, 6, 6], 1.2);
  }
  list
    .add('body', Armor, Upper, [0, 0, 18.5], [17, 27, 9], 2.6)
    .add('spine', Trim, Upper, [0, -1, 23.5], [6, 18, 1.4], 0)
    .add('head', Helmet, Upper, [0, 15, 21], [11, 8, 7], 2);
  addFace(list, 19, 21.5, 9, 3.4, null);
  if (
    profile === MiniatureProfile.MissileCarrier ||
    profile === MiniatureProfile.Gunship
  ) {
    list
      .pair('rack', Armor, Upper, [6, 0, 27], [7, 10, 6], 1.2)
      .pair('rack-tubes', Weapon, Upper, [6, 5.3, 27], [5, 1, 4], 0);
  } else {
    list
      .add('turret', Armor, Upper, [0, 2, 26], [10, 10, 5], 1.6)
      .add('turret-gun', Weapon, Upper, [0, 9, 26.5], [2.4, 9, 2.4], 0);
  }
}

/** LAM wings: swept trim panels off the torso back and a tail fin. */
function lamWings(f: IHumanoidFrame): readonly IMechPart[] {
  const top = f.torsoZ + f.torso[2] / 2;
  return new PartList()
    .pair(
      'wing',
      Trim,
      Upper,
      [f.torso[0] / 2 + 5, -f.torso[1] / 2 - 1, top - 2],
      [10, 7, 1.2],
      0.4,
    )
    .add(
      'wing-tail',
      Trim,
      Upper,
      [0, -f.torso[1] / 2 - 2, top + 2],
      [1.2, 6, 6],
      0.3,
      -15,
    ).parts;
}

function buildBiped(input: IMechModelInput): readonly IMechPart[] {
  const frame = FRAMES[input.profile];
  const list = new PartList();
  const strider = input.profile === MiniatureProfile.Strider;
  if (strider) addBirdLegs(list, frame);
  else addWalkingLegs(list, frame);
  addHumanoidUpper(list, frame, strider);
  addProfileKit(list, input.profile, input.kit, frame);
  // Walkers lean into the stride; the wings stay level on the leaned back.
  const body = strider ? list.parts : leanUpperBody(list.parts, frame.torsoZ);
  return input.archetype === 'lam' ? [...body, ...lamWings(frame)] : body;
}

/**
 * Build the part list for one miniature. Deterministic for identical input,
 * so callers can memoise on the input fields.
 */
export function buildMechModel(input: IMechModelInput): readonly IMechPart[] {
  let parts: readonly IMechPart[];
  if (input.archetype === 'quad') {
    const list = new PartList();
    addQuad(list, input.profile);
    parts = list.parts;
  } else {
    parts = buildBiped(input);
  }
  return scaleMechParts(parts, input.scale);
}

/**
 * Uniform scale about the model origin, the centre of the base on the
 * ground. Tilts are angles and stay unchanged. Extra fields such as mounts
 * and the upper/lower group are carried over untouched.
 */
export function scaleMechParts<T extends IMechPart>(
  parts: readonly T[],
  s: number,
): T[] {
  return parts.map((p) => ({
    ...p,
    center: [p.center[0] * s, p.center[1] * s, p.center[2] * s] as Vec3,
    size: [p.size[0] * s, p.size[1] * s, p.size[2] * s] as Vec3,
    bevel: p.bevel * s,
  }));
}
