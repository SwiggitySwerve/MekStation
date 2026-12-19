import type { Accent, IMiniatureRecipe, Pack } from './recipe';

/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import {
  MechPartGroup,
  MechPartMaterial,
  PartList,
  type IMechPart,
  type Vec3,
} from '../tabletop/mechKitParts';
import { addCockpit } from './cockpit';
import { addFlank } from './flanks';
import { addHull, type IBody } from './hull';
import { addLegs } from './legs';
import { accentSection } from './sectionTags';
import { addStrut } from './strut';
import { studyBuilders } from './voxelStudies/registry';

const { Armor, Frame, Trim, Weapon } = MechPartMaterial;
const upper = MechPartGroup.Upper;
const materials = new Map(
  Object.values(MechPartMaterial).map((item) => [String(item), item]),
);

function addPack(list: PartList, body: IBody, pack: Pack, winged: boolean) {
  const { z, top } = body;
  const y = -body.front - 1;
  if (winged || pack === 'wings') {
    list
      .pair(
        'wing',
        Armor,
        upper,
        [body.side + 4, y - 3, z + 1],
        [22, 9, 2.7],
        0.85,
        { yaw: -31, roll: -12 },
      )
      .pair(
        'tip',
        Trim,
        upper,
        [body.side + 11, y - 7, z + 4.7],
        [4.2, 6, 2.6],
        0.6,
        { yaw: -31, roll: -12 },
      )
      .add(
        'rudder',
        Trim,
        upper,
        [0, y - 4, top + 1],
        [1.9, 8.8, 11.5],
        0.55,
        -28,
      );
  }
  switch (pack) {
    case 'none':
    case 'wings':
      break;
    case 'jets':
      list
        .pair('jet', Frame, upper, [4.7, y, z], [5.5, 6, 13], 1.35, {
          pitch: -9,
        })
        .pair(
          'baffle',
          Trim,
          upper,
          [4.7, y - 0.8, z + 4.8],
          [5.9, 6.4, 3.1],
          0.8,
          { pitch: -9 },
        )
        .pair(
          'nozzle',
          Weapon,
          upper,
          [4.7, y + 0.1, z - 6.3],
          [4.4, 4.9, 3.7],
          1,
        );
      break;
    case 'vent':
      list.add('pack', Frame, upper, [0, y, z], [12, 5, 11], 1.1);
      for (const i of [-1, 0, 1])
        list.add(
          'vent' + i,
          Trim,
          upper,
          [0, y - 2.5, z + i * 2.5],
          [10, 1.3, 1.2],
          0.35,
          -19,
        );
      break;
    case 'spine':
      list
        .add('spine', Frame, upper, [0, y, z + 2], [5.6, 6, 17], 1.4, -9)
        .add('ridge', Trim, upper, [0, y - 2, z + 2], [2.6, 3.5, 18], 0.6, -9);
      break;
    case 'fin':
      list.add(
        'fin',
        Trim,
        upper,
        [0, y - 2, top + 1.6],
        [2.4, 10, 14],
        0.6,
        -35,
      );
      break;
    case 'tank':
      list
        .pair('tank', Frame, upper, [4.2, y - 1, z], [7, 7, 15], 2)
        .pair('cap', Armor, upper, [4.2, y - 1, z + 6.1], [7.5, 7.5, 2.8], 1);
      break;
    case 'mast':
      list
        .add('mast', Frame, upper, [0, y, top + 3], [2.4, 3.5, 14], 0.55)
        .add('radar', Trim, upper, [0, y, top + 9.3], [14, 3, 3], 0.65);
      break;
    case 'hump':
      list.add(
        'hump',
        Armor,
        upper,
        [0, y + 0.5, z + 2.6],
        [15, 8.7, 16.5],
        2.4,
        -10,
      );
      break;
    case 'split':
      list.pair('split', Trim, upper, [5.6, y, top + 1], [3, 6.8, 14.5], 0.9, {
        pitch: -18,
        roll: 16,
      });
      break;
  }
}

function addAccents(
  list: PartList,
  body: IBody,
  crown: Vec3,
  accents: readonly Accent[],
) {
  const { side, z, hip, top, front } = body;
  const anchors: Record<Accent[0], Vec3> = {
    chest: [0, front, z],
    top: [0, 0, top],
    back: [0, -front, z],
    crown,
    hips: [0, 0, hip],
    left: [-side, 0, z + 2.5],
    right: [side, 0, z + 2.5],
  };
  accents.forEach(([anchor, paint, offset, size, tilt, mirror], i) => {
    const [x, y, z] = anchors[anchor];
    const center: Vec3 = [x + offset[0], y + offset[1], z + offset[2]];
    const group = anchor === 'hips' ? MechPartGroup.Lower : upper;
    const bevel = Math.min(1, Math.min(...size) * 0.23);
    const color = materials.get(paint);
    if (!color) throw new Error('Unknown miniature paint ' + paint);
    // Mount a raised accent at the nearest point of the core. A bar
    // through the middle of a flush plate would paint over its front.
    const parentId =
      anchor === 'crown' ? 'head' : anchor === 'hips' ? 'pelvis' : 'torso';
    const parent = list.parts.find((part) => part.id === parentId)!;
    const mount = (point: Vec3, id: string) => {
      const gap = point.map(
        (v, k) => Math.abs(v - parent.center[k]) - parent.size[k] / 2,
      );
      const normal = gap.indexOf(Math.max(...gap));
      const flat =
        !parent.pitch &&
        !parent.roll &&
        !tilt?.pitch &&
        !tilt?.roll &&
        !tilt?.yaw;
      if (
        flat &&
        gap.every((value, k) =>
          k === normal ? value <= size[k] / 2 : value <= -parent.bevel,
        )
      )
        return;
      const inset = (k: number) => {
        const span = parent.size[k] * 0.28;
        const origin = parent.center[k];
        return origin + Math.max(-span, Math.min(span, point[k] - origin));
      };
      const width = Math.min(2.2, 0.62 * Math.min(...size));
      addStrut(
        list,
        id,
        [inset(0), inset(1), inset(2)],
        point,
        width,
        width,
        Frame,
        group,
      );
    };
    const start = list.parts.length;
    mount(center, 'socket-' + i);
    if (mirror === 'pair')
      mount([-center[0], center[1], center[2]], 'socket-l-' + i);
    if (mirror === 'pair')
      list.pair('accent-' + i, color, group, center, size, bevel, tilt);
    else list.add('accent-' + i, color, group, center, size, bevel, tilt);
    for (let k = start; k < list.parts.length; k++) {
      const part = list.parts[k]!;
      const side =
        mirror === 'pair'
          ? part.id.endsWith('-l') || part.id.startsWith('socket-l-')
            ? 'l'
            : 'r'
          : undefined;
      list.parts[k] = { ...part, section: accentSection(anchor, side) };
    }
  });
}

/** Builds an independent review model in tabletop space. Never substitutes
 * the new shapes in a live game or resolves a hidden contact. */
export function buildWorkshopModel(
  recipe: IMiniatureRecipe,
  presentation: 'gallery' | 'frame' = 'gallery',
): readonly IMechPart[] {
  // Only the inexpensive gallery thumbnails use suggested fittings. The
  // selected model always starts bare, including while its loadout is empty.
  const fittings = presentation === 'gallery';
  const buildStudy = studyBuilders.get(recipe.referenceId);
  if (buildStudy) return buildStudy(fittings);

  const list = new PartList();
  const hip = addLegs(list, recipe.stance);
  const body = addHull(list, hip, recipe.hull);
  const crown = addCockpit(list, body, recipe.cockpit, recipe.detail);
  addFlank(list, body, -1, recipe.arms[0], recipe.shoulders[0], fittings);
  addFlank(list, body, 1, recipe.arms[1], recipe.shoulders[1], fittings);
  const removablePack = recipe.pack === 'jets' || recipe.pack === 'mast';
  addPack(
    list,
    body,
    !fittings && removablePack ? 'none' : recipe.pack,
    recipe.stance === 'winged',
  );
  addAccents(
    list,
    body,
    crown,
    fittings
      ? recipe.accents
      : recipe.accents.filter(([, paint]) => paint !== Weapon),
  );
  return list.parts;
}
