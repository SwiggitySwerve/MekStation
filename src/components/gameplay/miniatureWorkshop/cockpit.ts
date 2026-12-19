import type { IBody } from './hull';
import type { Cockpit, Detail } from './recipe';

/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import {
  MechPartGroup,
  MechPartMaterial,
  PartList,
  type Vec3,
} from '../tabletop/mechKitParts';

const { Armor, Trim, Frame, Helmet, Eye, Glint, Weapon } = MechPartMaterial;
const upper = MechPartGroup.Upper;

// width, depth, height, forward fraction of hull, drop into chassis
const sizes: Record<
  Cockpit,
  readonly [number, number, number, number, number]
> = {
  visor: [10, 9, 7, 0.21, 0.9],
  bubble: [11, 11, 8, 0.4, 1.1],
  beak: [8, 14, 6, 0.86, 3.4],
  hood: [10, 10, 7, 0.46, 1.5],
  recess: [8, 7.5, 5.5, 0.9, 4.9],
  mask: [9.5, 9.8, 8.5, 0.36, 0.7],
  bridge: [15, 8, 5, 0.53, 2.1],
  offset: [8, 9, 6.7, 0.42, 1],
  turret: [10.5, 10.5, 5, 0.04, 0.75],
  mantis: [7, 10, 8, 0.95, 2.2],
};

export function addCockpit(
  list: PartList,
  body: IBody,
  shape: Cockpit,
  detail: Detail,
): Vec3 {
  const [w, d, h, advance, drop] = sizes[shape];
  const x = shape === 'offset' ? -body.side * 0.46 : 0;
  const y = body.front * advance,
    z = body.top - drop + h / 2;
  const roof = z + h / 2,
    face = y + d / 2;
  const dome = shape === 'bubble' || shape === 'turret';
  const eyeWidth = shape === 'turret' ? 4.4 : w * 0.78;
  const eyeHeight = shape === 'bubble' ? 3.8 : shape === 'mask' ? 1.4 : 2.1;
  list
    .add(
      'head',
      Helmet,
      upper,
      [x, y, z],
      [w, d, h],
      dome ? 3.4 : 1.5,
      shape === 'beak' ? 13 : 0,
    )
    .add(
      'visor',
      Weapon,
      upper,
      [x, face, z],
      [eyeWidth + 1, 1.25, eyeHeight + 1.3],
      0.35,
    )
    .add(
      'eye',
      Eye,
      upper,
      [x, face + 0.62, z],
      [eyeWidth, 0.6, eyeHeight],
      0.2,
    )
    .add(
      'glint',
      Glint,
      upper,
      [x - eyeWidth * 0.27, face + 1, z + 0.18],
      [eyeWidth * 0.24, 0.28, eyeHeight * 0.61],
      0.08,
    );
  if (shape === 'hood')
    list.add(
      'hood',
      Armor,
      upper,
      [x, y + 0.8, roof - 0.3],
      [w + 3, d + 2.6, 2.4],
      0.8,
      6,
    );
  if (shape === 'mask')
    list
      .add('mask', Weapon, upper, [x, face + 1, z - 0.6], [1.6, 1.1, 3.4], 0.28)
      .add('jaw', Helmet, upper, [x, face - 0.25, z - 2.9], [6.5, 3, 3.2], 0.6);
  if (shape === 'beak')
    list.add(
      'nose',
      Frame,
      upper,
      [x, face - 1.2, z - 2.3],
      [5.4, 6, 2.7],
      0.6,
      11,
    );
  if (shape === 'mantis')
    list.pair(
      'sensors',
      Eye,
      upper,
      [w / 2, y + 1.5, z + 1],
      [2.8, 5, 3],
      0.7,
      { yaw: 16 },
    );
  const add = (offset: Vec3, size: Vec3, material = Trim, pitch = 0) => {
    list.add(
      'detail',
      material,
      upper,
      [x + offset[0], y + offset[1], roof + offset[2]],
      size,
      0.55,
      pitch,
    );
  };
  const pair = (
    offset: Vec3,
    size: Vec3,
    roll: number,
    pitch: number,
    material = Trim,
  ) => {
    for (const direction of [-1, 1])
      list.add(
        'detail-' + direction,
        material,
        upper,
        [x + direction * offset[0], y + offset[1], roof + offset[2]],
        size,
        0.44,
        { roll: roll * direction, pitch },
      );
  };
  switch (detail) {
    case 'crest':
      add([0, -0.5, 1.2], [2.5, d + 2, 3.8], Armor, -9);
      break;
    case 'horns':
      pair([w / 2 - 0.2, 1, 1], [1.8, 2.7, 7.3], 34, 11, Helmet);
      break;
    case 'whip':
      add([w / 2 - 1, -2, 2], [0.8, 0.85, 9], Frame, -9);
      break;
    case 'brow':
      add([0, d / 2 - 0.5, -1], [w + 1.8, 3.5, 1.9], Armor, -15);
      break;
    case 'cheeks':
      pair([w / 2 - 0.2, d / 2 - 1, -h / 2 - 0.7], [2.5, 4, 5], 16, 4, Frame);
      break;
    case 'beacon':
      add([0, 0, 0.8], [4, 3.4, 3], Eye);
      break;
    case 'tusks':
      pair([w * 0.33, d / 2 + 1, -h * 0.78], [1.7, 5.8, 2.3], 12, -24, Helmet);
      break;
    case 'ears':
      pair([w / 2, 0, 0.2], [2.1, 3.6, 6.6], 14, -25, Armor);
      break;
    case 'chin':
      add([0, d / 2 - 0.7, -h + 0.4], [w * 0.78, 4.5, 2.6], Frame, 7);
      break;
    case 'cowl':
      pair([w * 0.56, -1.7, -2.4], [3, d + 1.7, h + 1], -8, -11, Armor);
      break;
    case 'sensor':
      add([0, -0.75, 1.15], [w * 0.85, 2.9, 2.6], Frame);
      break;
    case 'plain':
      break;
  }
  return [x, y, roof];
}
