import type { IBody } from './hull';
import type { Arm, Shoulder } from './recipe';

/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import {
  MechPartGroup,
  MechPartMaterial,
  PartList,
  type Vec3,
} from '../tabletop/mechKitParts';

const { Armor, Trim, Frame, Weapon, Glint, Helmet } = MechPartMaterial;
const upper = MechPartGroup.Upper;

/** Local axes point outboard, forward and up on either side. */
function sideBuilder(list: PartList, body: IBody, direction: number) {
  const key = direction < 0 ? 'l' : 'r';
  return (
    name: string,
    material: MechPartMaterial,
    at: Vec3,
    size: Vec3,
    bevel = 1,
    pitch = 0,
    roll = 0,
    yaw = 0,
  ) => {
    const [u, v, h] = at;
    list.add(
      name + '-' + key,
      material,
      upper,
      [(body.side + u) * direction, v, body.z + h],
      size,
      bevel,
      { pitch, roll: roll * direction, yaw: yaw * direction },
    );
  };
}

type AddPart = ReturnType<typeof sideBuilder>;
function vents(
  add: AddPart,
  prefix: string,
  y: number,
  midX: number,
  midZ: number,
) {
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      add(
        prefix + x + ':' + z,
        Weapon,
        [midX + x * 1.63, y, midZ + z * 1.65],
        [2.3, 1.4, 2.3],
        0.5,
      );
    }
}

function addArm(add: AddPart, arm: Arm, direction: number, fittings: boolean) {
  if (arm === 'none') return;
  const reach = direction > 0 ? 1.6 : -0.6;
  const short = arm === 'stub' || arm === 'box' || arm === 'pod';
  const joint = short ? 1.5 : 0.6;
  add('pivot', Frame, [1.1, 0, joint], [5, 6, 5.8], 1.55);
  if (short) {
    const box = arm === 'box';
    const side = box ? 4.4 : 3;
    const depth = box ? 12 : arm === 'stub' ? 8 : 15;
    add(
      'pod',
      Armor,
      [side, 1.4, 1.3],
      [box ? 9.8 : 6.5, depth, box ? 10 : 6.5],
      box ? 1.2 : 2,
      arm === 'stub' ? -4 : 0,
    );
    if (!fittings) return;
    const face = depth / 2 + 1.4;
    if (box) {
      add('box-rim', Trim, [side, face - 0.5, 1.3], [8, 1.6, 8], 0.7);
      vents(add, 'port', face + 0.5, side, 1.3);
    } else {
      add(
        'pod-front',
        Weapon,
        [side, face, 1.3],
        [4, arm === 'stub' ? 3 : 6, 3.9],
        1,
      );
    }
    return;
  }
  const x = 3.5;
  const y = 4 + reach;
  add('shoulder', Armor, [3, 0, 1.2], [6.9, 8.3, 6.9], 1.55);
  add('bicep', Frame, [x, reach * 0.5, -2.9], [4.6, 5, 7.5], 0.85, -12);
  if (arm === 'barrel' || arm === 'twin') {
    add(
      'forearm',
      Armor,
      [x, y - 1.6, -4.5],
      [arm === 'twin' ? 7.6 : 6.4, 12, 6],
      1.35,
    );
    if (!fittings) return;
    const barrels = arm === 'twin' ? [-1.85, 1.85] : [0];
    for (const dx of barrels) {
      const diameter = arm === 'twin' ? 2.6 : 3.7;
      add(
        'barrel' + dx,
        Weapon,
        [x + dx, y + 9, -4.5],
        [diameter, 13, diameter],
        0.85,
      );
      add(
        'sleeve' + dx,
        Frame,
        [x + dx, y + 12, -4.5],
        [diameter + 0.9, 3.1, diameter + 0.9],
        0.7,
      );
    }
    return;
  }
  if (arm === 'claw') {
    add('forearm', Armor, [x, y - 1, -3.4], [7.8, 10, 7], 2);
    if (!fittings) return;
    for (const p of [-1, 1]) {
      add(
        'talon' + p,
        Trim,
        [x, y + 6, -3.4 + 3 * p],
        [6.8, 9.8, 3.3],
        1.2,
        p * 14,
      );
    }
    add('palm', Weapon, [x, y + 4, -3.4], [4, 4, 3.2], 0.6);
    return;
  }
  const heavy = arm === 'gauntlet';
  add(
    'forearm',
    heavy ? Armor : Frame,
    [x, y - 1.7, -6.4],
    [heavy ? 7.9 : 5.3, heavy ? 8 : 5.6, 8.7],
    1.15,
    -25,
  );
  add('hand', Weapon, [x, y, -10.1], [heavy ? 6 : 4.3, 5, 3.6], 0.8, -18);
  if (!fittings) return;
  switch (arm) {
    case 'shield':
      add(
        'buckler',
        Armor,
        [x + 2.9, y + 2, -5.7],
        [4, 11, 16.5],
        1,
        -12,
        4,
        27,
      );
      add(
        'rim',
        Trim,
        [x + 4.4, y + 2.7, -5.7],
        [1.7, 10.6, 3.4],
        0.55,
        -12,
        4,
        27,
      );
      break;
    case 'hammer':
    case 'blade':
    case 'fork':
      add('grip', Frame, [x, y + 1.6, -5], [1.6, 1.6, 17.5], 0.5, 23);
      if (arm === 'blade')
        add('blade', Helmet, [x, y + 6.5, 3.3], [2, 5.4, 12.8], 0.65, 25);
      if (arm === 'hammer')
        add('hammer', Trim, [x, y + 5.3, 2.3], [6, 10, 6.3], 1, 22);
      if (arm === 'fork')
        for (const p of [-1, 1])
          add(
            'tine' + p,
            Trim,
            [x + 1.9 * p, y + 7, 4],
            [1.7, 1.8, 11],
            0.45,
            25,
            10 * p,
          );
      break;
    case 'hand':
    case 'gauntlet':
      break;
  }
}

function addShoulder(add: AddPart, item: Shoulder, h: number) {
  if (item === 'none') return;
  // Mantle extends onto the hull even for armless walkers.
  add('mantle', Frame, [0, 0, h - 2], [5.8, 7.6, 5.2], 1.15);
  switch (item) {
    case 'pad':
      add('pad', Trim, [2, 0, h], [8, 9.5, 3.3], 0.9);
      break;
    case 'slope':
      add('slope', Armor, [2, 0, h - 0.6], [10.5, 11, 4.6], 1, 0, 30);
      break;
    case 'rack':
      add('rack', Armor, [1.7, -0.6, h + 3], [10.3, 11, 10], 1.45);
      add('rack-rim', Trim, [1.7, 4.8, h + 3], [8.2, 1.5, 8.2], 0.7);
      vents(add, 'rack-port', 5.9, 1.7, h + 3);
      break;
    case 'drum':
      add('drum', Armor, [2.3, 0, h + 1.5], [8.8, 10.9, 8.8], 2.6);
      add('hub', Weapon, [2.3, 5, h + 1.5], [5.6, 2.5, 5.6], 1.8);
      break;
    case 'tower':
      add('tower', Armor, [0, 0, h + 4.4], [8, 11, 13.4], 1.25);
      add('mouth', Weapon, [0, 6, h + 6], [5.5, 5.4, 5.8], 0.8);
      break;
    case 'spike':
      add('spike', Helmet, [2, 0, h + 3.2], [3.2, 4.4, 11.7], 0.9, -17, 28);
      break;
    case 'fin':
      add('fin', Trim, [1.9, -1, h + 3], [2.3, 10, 12], 0.65, -26, 17);
      break;
    case 'tube':
      add('turret', Armor, [0, -1, h + 1.6], [6.5, 9.4, 7], 1.15);
      add('tube', Weapon, [0, 8.4, h + 2.4], [3.7, 18.3, 3.7], 0.82, -5);
      add('sleeve', Frame, [0, 14, h + 2.9], [4.8, 2.9, 4.8], 0.9, -5);
      break;
    case 'dish':
      add('post', Frame, [0, -1, h + 3.4], [2.2, 2.3, 9.4], 0.55);
      add('dish', Trim, [0, 0, h + 7], [8.6, 3.1, 6.6], 1.3, -21);
      add('lens', Glint, [0, 1.7, h + 7], [3.8, 1.8, 3.8], 0.65, -21);
      break;
    case 'guard':
      add('guard', Armor, [2, 0, h + 0.5], [5.2, 9.6, 8.5], 1.4, 0, 12);
      break;
    case 'vent':
      add('vent', Armor, [1, 0, h + 1.3], [7, 9, 7], 0.9);
      for (const i of [-1, 0, 1])
        add(
          'slat' + i,
          Weapon,
          [1, 4.4, h + 1.3 + i * 1.8],
          [5, 1.3, 0.85],
          0.28,
          9,
        );
      break;
  }
}

export function addFlank(
  list: PartList,
  body: IBody,
  side: number,
  arm: Arm,
  shoulder: Shoulder,
  fittings: boolean,
): void {
  const add = sideBuilder(list, body, side);
  addArm(add, arm, side, fittings);
  const modular =
    shoulder === 'rack' ||
    shoulder === 'tube' ||
    shoulder === 'drum' ||
    shoulder === 'tower' ||
    shoulder === 'dish';
  addShoulder(add, !fittings && modular ? 'pad' : shoulder, body.top - body.z);
}
