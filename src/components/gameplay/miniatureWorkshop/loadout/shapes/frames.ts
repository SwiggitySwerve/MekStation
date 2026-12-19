/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial } from '../../../tabletop/mechKitParts';
import { facet, type Shape } from './relief';

const { Armor, Trim, Frame, Weapon, Eye, Helmet, Glint } = MechPartMaterial;

// A low sled carrying two long parallel vanes and a stripe of exposed light.
export const gauss: Shape = ({ box, pair }, { size, rating = 0 }, detail) => {
  const end = 8 + size;
  const back = 2 + Math.min(3, Math.max(0, Math.floor(rating / 10) - 1));
  box('yoke', Armor, [-2, 1, -1], [2, back, 1]);
  box('sail', Trim, [-1, 1, 1], [1, back, 2]);
  box('sled', Frame, [-1, back, -1], [1, end - 1, 0]);
  box('ribbon', Eye, [-1, back, 0], [1, end - 2, 1]);
  pair('vane', Weapon, [1, back, -1], [2, end, 1]);
  if (detail >= 2) {
    pair('vane-edge', Trim, [1, back, 1], [1.5, end - 1, 1.5]);
    pair('vane-tip', Helmet, [1, end, 0], [2, end + 0.5, 1]);
  }
  if (detail === 4)
    pair('vane-inlay', Eye, [1, end + 0.5, 0.25], [1.5, end + 0.75, 0.5]);
};

// A tall block takes the place of the long dark step on larger models.
// The Marauder crest stays long and the Atlas gets a squat cross-shaped cap.
export const autocannon: Shape = (
  layer,
  { size, rating = 5, variant },
  detail,
) => {
  const { box, pair } = layer;
  const end = 12 - size;
  const shoulder = 2 + size;
  const cap = end - (rating >= 10 ? 3 : 2);
  box('block', Armor, [-1, 1, -2], [1, shoulder, 1]);
  box('rise', Trim, [-1, 2, 1], [1, shoulder, 2]);
  box('spar', Weapon, [-1, shoulder, -1], [1, end, 1]);
  if (rating >= 5) pair('band', Armor, [1, cap, -1], [2, end - 1, 1]);
  else if (rating >= 4) box('band', Armor, [-1, cap, 1], [1, end - 1, 2]);
  if (rating >= 10) box('arch', Frame, [-1, cap, 1], [1, end - 1, 2]);
  if (rating >= 20) box('chin', Frame, [-1, cap, -2], [1, end - 1, -1]);
  if (variant === 'ultra') pair('split', Helmet, [1, 2, 0], [2, shoulder, 1]);
  if (detail >= 2) pair('inlay', Helmet, [1, shoulder, 0], [1.5, cap, 0.5]);
  if (detail === 4)
    box('insignia', Trim, [-0.75, end, 0.5], [0.75, end + 0.25, 0.75]);
  facet(layer, detail, end, Frame);
};

export const rotary: Shape = ({ box, pair }, { size, rating = 5 }, detail) => {
  const end = 5 + size;
  box('hub', Armor, [-2, 1, -2], [2, 3, 2]);
  box('axle', Frame, [-1, 3, -1], [1, end - 1, 1]);
  pair('high', Weapon, [1, 3, 1], [2, end, 2]);
  pair('low', Trim, [1, 3, -2], [2, end - (rating < 5 ? 1 : 0), -1]);
  if (detail >= 2) pair('stud', Helmet, [1, end, 1], [1.5, end + 0.5, 1.5]);
  if (detail === 4)
    pair('pin', Eye, [1, end + 0.5, 1], [1.25, end + 0.75, 1.25]);
};

export const machineGun: Shape = ({ box, pair }, { size, variant }, detail) => {
  const end = 4 + size;
  box('base', Armor, [-1, 1, -1], [1, 3, 1]);
  box('ledge', Frame, [-1, 3, -1], [1, end - 1, 0]);
  box('notch', Weapon, [-1, 2, 1], [1, 3, 2]);
  box('signal', Trim, [-1, end - 1, -1], [1, end, 0]);
  if (variant === 'array') pair('tabs', Weapon, [1, 2, -1], [2, end - 1, 0]);
  if (detail >= 2) pair('pixels', Helmet, [0.5, end, -1], [1, end + 0.5, -0.5]);
  if (detail === 4)
    pair('dots', Frame, [0.5, end + 0.5, -1], [0.75, end + 0.75, -0.75]);
};

// A broad box pod on a short neck, unlike any cannon. Two walls and a floor
// frame one deep launch bay that ends at a dark back wall. The lid stops a
// unit short of the mouth, so the bay reads from above as well as the front.
const arrowPod: Shape = ({ box, pair }, { size }, detail) => {
  const end = 5 + size;
  box('neck', Weapon, [-1, 1, -1], [1, 2, 1]);
  box('breech', Armor, [-2, 2, -2], [2, 3, 2]);
  box('back', Weapon, [-1, 3, -1], [1, 4, 1]);
  // The dark liner keeps the open bay distinct from the blue outer shell.
  const inner = detail === 1 ? 1 : 1.5;
  pair('wall', Armor, [inner, 3, -2], [2, end, 1]);
  if (detail >= 2) pair('liner', Frame, [1, 3, -2], [inner, end, 1]);
  box('floor', Frame, [-1, 3, -2], [1, end, -1]);
  box('lid', Trim, [-2, 3, 1], [2, end - 1, 2]);
  if (detail >= 2) {
    pair('bezel', Helmet, [1, end, -2], [1.5, end + 0.5, 1]);
    box('sill', Trim, [-1, end, -2], [1, end + 0.5, -1.5]);
    box('rail', Helmet, [-0.5, 4, -1], [0.5, end, -0.5]);
  }
  if (detail === 4) {
    pair('stud', Eye, [1, end + 0.5, -0.5], [1.25, end + 0.75, 0]);
    box('rail-cap', Glint, [-0.25, 4, -0.5], [0.25, end, -0.25]);
  }
};

export const artillery: Shape = (layer, style, detail) => {
  if (style.variant === 'arrow-iv') return arrowPod(layer, style, detail);
  const { size, rating = 4 } = style;
  const { box, pair } = layer;
  const end = 7 + size;
  const width = rating <= 1 ? 1 : rating <= 2 ? 2 : rating <= 4 ? 3 : 4;
  box('tower', Armor, [-1, 1, -2], [1, end - 1, 2]);
  pair('buttress', Frame, [1, 1, -1], [2, 1 + width, 1]);
  box('square', Weapon, [-2, end - 1, -2], [2, end, 2]);
  box('plate', Trim, [-1, end, -1], [1, end + 1, 1]);
  if (detail >= 2) pair('pip', Helmet, [1, end, 1], [1.5, end + 0.5, 1.5]);
  facet(layer, detail, end + 1, Weapon);
};
