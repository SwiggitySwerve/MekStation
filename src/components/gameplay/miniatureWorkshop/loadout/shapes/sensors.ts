/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial } from '../../../tabletop/mechKitParts';
import { facet, type Shape } from './relief';

const { Armor, Trim, Frame, Weapon, Eye, Helmet, Glint } = MechPartMaterial;

// A full-width lamp drum on a short pivot, with a brim over the lens.
const searchlight: Shape = (layer, { size }, detail) => {
  const { box, pair } = layer;
  const end = 4 + size;
  box('pivot', Weapon, [-1, 1, -1], [1, 2, 1]);
  box('drum', Armor, [-2, 2, -2], [2, end - 1, 2]);
  box('lens', Eye, [-1, end - 1, -1], [1, end, 1]);
  box('brim', Trim, [-2, end - 1, 1], [2, end, 2]);
  if (detail >= 2)
    pair('shutter', Frame, [1, end - 1, -1], [1.5, end - 0.5, 1]);
  facet(layer, detail, end, Helmet);
};

// A slender pointer: a sighting rail on top and a half-height emitter nose.
const tag: Shape = ({ box, pair }, { size }, detail) => {
  const end = 5 + size;
  box('body', Armor, [-1, 1, -1], [1, end - 1, 1]);
  box('rail', Trim, [-1, 2, 1], [1, end - 2, 2]);
  box('emitter', Eye, [-1, end - 1, -1], [1, end, 0]);
  if (detail >= 2) {
    pair('sight', Frame, [0.5, end - 2, 1], [1, end - 1.5, 1.5]);
    box('beam', Helmet, [-0.5, end, -1], [0.5, end + 0.5, -0.5]);
  }
  if (detail === 4)
    box('dot', Glint, [-0.25, end + 0.5, -1], [0.25, end + 0.75, -0.75]);
};

// The same emitter on a low sliver, two units shorter and without the rail.
const lightTag: Shape = ({ box }, { size }, detail) => {
  const end = 3 + size;
  box('mount', Armor, [-1, 1, -1], [1, 2, 1]);
  box('sliver', Weapon, [-1, 2, -1], [1, end - 1, 0]);
  box('emitter', Eye, [-1, end - 1, -1], [1, end, 0]);
  if (detail >= 2) box('beam', Helmet, [-0.5, end, -1], [0.5, end + 0.5, -0.5]);
  if (detail === 4)
    box('dot', Glint, [-0.25, end + 0.5, -1], [0.25, end + 0.75, -0.75]);
};

/** Named scanners. Any other subtype keeps the standard probe dish. */
export const sensorHeads: ReadonlyMap<string, Shape> = new Map([
  ['searchlight', searchlight],
  ['tag', tag],
  ['light-tag', lightTag],
]);
