/** Original art directions for the miniature review gallery. These are
 * presentation data, never game mechanics or live unit identifiers.
 * @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 */
import type { IPartTilt, Vec3 } from '../tabletop/mechKitParts';

export const STUDY = {
  archer: 'archer-arc-2r',
  atlas: 'atlas-as7-d',
  awesome: 'awesome-aws-8q',
  battlemaster: 'battlemaster-blr-1g',
  catapult: 'catapult-cplt-c1',
  griffin: 'griffin-grf-1n',
  hunchback: 'hunchback-hbk-4g',
  jenner: 'jenner-jr7-d',
  kingCrab: 'king-crab-kgc-0000',
  locust: 'locust-lct-1v',
  marauder: 'marauder-mad-3r',
  phoenixHawk: 'phoenix-hawk-pxh-1',
  rifleman: 'rifleman-rfl-3n',
  shadowHawk: 'shadow-hawk-shd-2h',
  thunderbolt: 'thunderbolt-tdr-5s',
  urbanmech: 'urbanmech-um-r60',
  warhammer: 'warhammer-whm-6r',
  wolverine: 'wolverine-wvr-6r',
} as const;
export const ATLAS_STUDY = STUDY.atlas;
export const MARAUDER_STUDY = STUDY.marauder;

export type Stance =
  | 'runner'
  | 'reverse'
  | 'stride'
  | 'braced'
  | 'stout'
  | 'pillar'
  | 'prowler'
  | 'spider'
  | 'carrier'
  | 'treads'
  | 'tripod'
  | 'winged';
export type Hull =
  | 'wedge'
  | 'barrel'
  | 'keel'
  | 'block'
  | 'shield'
  | 'saucer'
  | 'taper'
  | 'arch'
  | 'castle'
  | 'slab';
export type Cockpit =
  | 'visor'
  | 'bubble'
  | 'beak'
  | 'hood'
  | 'recess'
  | 'mask'
  | 'bridge'
  | 'offset'
  | 'turret'
  | 'mantis';
export type Arm =
  | 'none'
  | 'hand'
  | 'gauntlet'
  | 'claw'
  | 'barrel'
  | 'twin'
  | 'pod'
  | 'box'
  | 'shield'
  | 'blade'
  | 'hammer'
  | 'fork'
  | 'stub';
export type Shoulder =
  | 'none'
  | 'pad'
  | 'slope'
  | 'rack'
  | 'drum'
  | 'tower'
  | 'spike'
  | 'fin'
  | 'tube'
  | 'dish'
  | 'guard'
  | 'vent';
export type Pack =
  | 'none'
  | 'jets'
  | 'vent'
  | 'spine'
  | 'fin'
  | 'tank'
  | 'wings'
  | 'mast'
  | 'hump'
  | 'split';
export type Detail =
  | 'plain'
  | 'crest'
  | 'horns'
  | 'whip'
  | 'brow'
  | 'cheeks'
  | 'beacon'
  | 'tusks'
  | 'ears'
  | 'chin'
  | 'cowl'
  | 'sensor';

/** Relative to the selected attachment. x right, y forward, z up.
 * Chest is the front skin, top is the roof, back is the rear skin,
 * crown is the top of the head. 'pair' mirrors about the anchor's x plane.
 * Typical torso is 20 wide, 13 deep and 12 high. Arms sit near x +/-14.
 */
export type Accent = readonly [
  anchor: 'chest' | 'top' | 'back' | 'crown' | 'left' | 'right' | 'hips',
  material: 'armor' | 'trim' | 'frame' | 'helmet' | 'eye' | 'weapon' | 'glint',
  offset: Vec3,
  size: Vec3,
  tilt?: IPartTilt,
  mirror?: 'pair',
];

export interface IMiniatureRecipe {
  readonly referenceId: string;
  readonly stance: Stance;
  readonly hull: Hull;
  readonly cockpit: Cockpit;
  readonly arms: readonly [Arm, Arm];
  readonly shoulders: readonly [Shoulder, Shoulder];
  readonly pack: Pack;
  readonly detail: Detail;
  readonly accents: readonly Accent[];
}

/** Left and right always mean the figure's own left and right. */
export function model(
  referenceId: string,
  stance: Stance,
  hull: Hull,
  cockpit: Cockpit,
  arms: readonly [Arm, Arm],
  shoulders: readonly [Shoulder, Shoulder],
  pack: Pack,
  detail: Detail,
  ...accents: readonly Accent[]
): IMiniatureRecipe {
  return {
    referenceId,
    stance,
    hull,
    cockpit,
    arms,
    shoulders,
    pack,
    detail,
    accents,
  };
}
