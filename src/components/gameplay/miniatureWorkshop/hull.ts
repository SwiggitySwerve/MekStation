import type { Hull } from './recipe';

/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import {
  MechPartGroup,
  MechPartMaterial,
  PartList,
  type Vec3,
} from '../tabletop/mechKitParts';

const { Armor, Frame, Trim, Weapon } = MechPartMaterial;
const upper = MechPartGroup.Upper;

// Each hull has a different envelope, hardpoints and waist profile.
// Distances are model units. The upper body turns as a single assembly.
const dimensions: Record<Hull, Vec3> = {
  wedge: [20, 14, 10.5],
  barrel: [18, 17, 15],
  keel: [16, 21, 11],
  block: [19, 13, 12],
  shield: [23, 13, 13],
  saucer: [25, 17, 8.5],
  taper: [21, 12, 12.5],
  arch: [20, 12, 13],
  castle: [21, 15, 15],
  slab: [25, 15, 11],
};

export interface IBody {
  readonly side: number;
  readonly front: number;
  readonly z: number;
  readonly top: number;
  readonly hip: number;
}

export function addHull(list: PartList, hip: number, shape: Hull): IBody {
  const size = dimensions[shape];
  const [w, d, h] = size;
  const side = w / 2,
    front = d / 2;
  const z = hip + h / 2 + 2.3,
    top = z + h / 2;
  list.add('waist', Frame, upper, [0, 0, hip + 2.5], [12, 10, 5.2], 1.5);
  const box = (s: Vec3, bevel: number, pitch = 0) => {
    list.add('torso', Armor, upper, [0, 0, z], s, bevel, pitch);
  };
  switch (shape) {
    case 'barrel':
      box(size, 5.2);
      list
        .add(
          'barrel-band',
          Frame,
          upper,
          [0, 0, z - 2.4],
          [w + 0.9, d + 0.9, 1.7],
          5,
        )
        .add('lid', Trim, upper, [0, 0, top - 0.5], [w - 1, d - 1, 2.6], 4.5);
      break;
    case 'wedge':
      box(size, 2.4, 13);
      list.pair(
        'rake',
        Trim,
        upper,
        [side - 2.3, 2, z + 2.1],
        [5.2, 13, 5.2],
        1.2,
        { pitch: 22, yaw: 13 },
      );
      break;
    case 'keel':
      box(size, 3.3);
      list
        .add(
          'prow',
          Trim,
          upper,
          [0, front - 1, z - 1.3],
          [10, 7, 7.8],
          1.8,
          17,
        )
        .pair(
          'sill',
          Frame,
          upper,
          [side - 0.2, 1, z - 1],
          [2.2, 16, 4.8],
          0.7,
          { pitch: 6 },
        );
      break;
    case 'block':
      box(size, 1.15);
      list.pair(
        'rail',
        Trim,
        upper,
        [side - 2.5, 1, top - 0.2],
        [3, 12, 2],
        0.65,
      );
      break;
    case 'shield':
      box([w - 4, d - 1, h], 2);
      list
        .pair(
          'breastplate',
          Armor,
          upper,
          [w * 0.25, 2, z + 1.7],
          [w * 0.54, d - 2, 10],
          2.3,
          { roll: 19, yaw: 11 },
        )
        .add(
          'breastbone',
          Trim,
          upper,
          [0, front + 0.1, z],
          [5, 3, 10],
          0.8,
          10,
        );
      break;
    case 'saucer':
      box(size, 4);
      list
        .add('rim', Trim, upper, [0, 0, z + 0.1], [w + 2, d + 2, 1.9], 5)
        .add(
          'underbody',
          Frame,
          upper,
          [0, 0, z - 3.5],
          [w - 5, d - 2, 3.3],
          2,
        );
      break;
    case 'taper':
      box([w - 7, d, h], 1.8);
      list
        .pair(
          'flare',
          Armor,
          upper,
          [side - 4, 0, z + 1.5],
          [6, 12.5, h - 1.8],
          1.9,
          { roll: 23 },
        )
        .pair(
          'intake',
          Weapon,
          upper,
          [side - 3, 6, z + 3.4],
          [4.2, 1.5, 3.1],
          0.35,
        );
      break;
    case 'arch':
      box([w - 2, d, h - 2], 2.4);
      list
        .pair(
          'yoke',
          Armor,
          upper,
          [side - 2, -0.5, z + 3.5],
          [5, 12, 11],
          1.6,
          { roll: -5 },
        )
        .add('bridge', Trim, upper, [0, -3.9, top], [14, 5, 3], 1.2);
      break;
    case 'castle':
      box(size, 2);
      list
        .pair('buttress', Armor, upper, [side - 1, 1, z], [4.3, 13, 16], 1.3, {
          pitch: -6,
        })
        .pair('collar', Trim, upper, [side - 1, 0, top], [5, 12, 2.2], 0.55);
      break;
    case 'slab':
      box(size, 1.4);
      list
        .add(
          'chin-rail',
          Frame,
          upper,
          [0, front - 1.8, z - 4.2],
          [w, 4.2, 3],
          0.8,
        )
        .pair(
          'slab-cheek',
          Trim,
          upper,
          [side - 3.5, front - 1, z + 2],
          [6, 4, 5],
          1.2,
          { yaw: 12 },
        );
  }
  return { side, front, z, top, hip };
}
