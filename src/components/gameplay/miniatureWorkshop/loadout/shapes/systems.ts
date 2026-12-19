/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial } from '../../../tabletop/mechKitParts';
import { meleeTools } from './melee';
import { facet, type Shape } from './relief';
import { sensorHeads } from './sensors';

const { Armor, Trim, Frame, Weapon, Eye, Helmet } = MechPartMaterial;

/** A named subtype with its own sculpt replaces the standard shape. */
const withSubtypes =
  (named: ReadonlyMap<string, Shape>, standard: Shape): Shape =>
  (layer, style, detail) =>
    ((style.variant && named.get(style.variant)) || standard)(
      layer,
      style,
      detail,
    );

const pick: Shape = ({ box, pair }, { size }, detail) => {
  const end = 5 + size * 2;
  box('grip', Weapon, [-1, 1, -1], [1, end - 3, 1]);
  pair('guard', Armor, [1, 2, -1], [2, 3, 1]);
  box('hook', Trim, [-1, end - 3, -2], [1, end - 1, 1]);
  box('tooth', Helmet, [-1, end - 1, -2], [1, end, 0]);
  if (detail >= 2) box('edge', Eye, [-0.5, end, -2], [0.5, end + 0.5, -0.5]);
  if (detail === 4)
    box('point', Helmet, [-0.25, end + 0.5, -2], [0.25, end + 0.75, -1.5]);
};

export const melee = withSubtypes(meleeTools, pick);

export const shield: Shape = (layer, { size }, detail) => {
  const { box, pair } = layer;
  const end = 2 + size;
  box('kite', Armor, [-1, 1, -2], [1, end, 2]);
  pair('wings', Trim, [1, 1, -1], [2, end, 2]);
  box('boss', Helmet, [-1, end, -1], [1, end + 1, 1]);
  if (detail >= 2) pair('chevron', Frame, [1, end, 0], [2, end + 0.5, 0.5]);
  facet(layer, detail, end + 1);
};

const dish: Shape = (layer, { size }, detail) => {
  const { box, pair } = layer;
  const end = 3 + size;
  box('stalk', Weapon, [-1, 1, -1], [1, end - 2, 1]);
  box('dish', Armor, [-2, end - 2, -1], [2, end - 1, 1]);
  pair('ear', Trim, [1, end - 2, 1], [2, end - 1, 2]);
  box('glass', Eye, [-1, end - 1, -1], [1, end, 1]);
  if (detail >= 2)
    pair('receptor', Helmet, [1, end - 1, 1], [1.5, end - 0.5, 1.5]);
  facet(layer, detail, end, Helmet);
};

export const sensor = withSubtypes(sensorHeads, dish);

export const electronics: Shape = (layer, { size }, detail) => {
  const { box } = layer;
  const end = 2 + size;
  box('board', Armor, [-2, 1, -1], [2, end, 1]);
  box('chip', Weapon, [-1, end, -1], [1, end + 1, 1]);
  box('beacon', Eye, [-2, end - 1, 1], [-1, end, 2]);
  box('contact', Helmet, [1, 1, -2], [2, end - 1, -1]);
  if (detail >= 2) box('trace', Trim, [-1, 1.5, 1], [1.5, 2, 1.5]);
  facet(layer, detail, end + 1);
};

export const jump: Shape = ({ box, pair }, { size, variant }, detail) => {
  const end = 3 + size;
  box('pack', Armor, [-1, 1, -1], [1, end - 1, 2]);
  pair('fins', Trim, [1, 1, -1], [2, end - 1, variant === 'wing' ? 2 : 0]);
  box('skirt', Frame, [-1, end - 1, -2], [1, end, 1]);
  box('glow', Eye, [-1, end, -2], [1, end + 1, -1]);
  if (detail >= 2)
    pair('plume', Helmet, [0.5, end + 1, -2], [1, end + 1.5, -1.5]);
  if (detail === 4)
    pair('ember', Eye, [0.5, end + 1.5, -2], [0.75, end + 1.75, -1.75]);
};

export const heatSink: Shape = (layer, { size, variant }, detail) => {
  const { box, pair } = layer;
  const end = 2 + 2 * size;
  box('core', Weapon, [-1, 1, -1], [1, end, 1]);
  for (let i = 0; i <= size; i++) {
    const y = 1 + i * 2;
    pair(
      'fin-' + i,
      Frame,
      [1, y, -2],
      [2, y + 1, variant === 'compact' ? 1 : 2],
    );
    if (variant === 'double')
      box('bridge-' + i, Armor, [-1, y, 1], [1, y + 1, 2]);
    if (detail >= 2) box('glow-' + i, Eye, [-0.5, y, -1.5], [0.5, y + 0.5, -1]);
  }
  facet(layer, detail, end, variant === 'laser' ? Eye : Trim);
};

export const ammo: Shape = (layer, { size }, detail) => {
  const { box } = layer;
  const end = 3 + size;
  box('case', Armor, [-2, 1, -1], [2, end, 1]);
  box('band', Frame, [-2, 2, 1], [2, 3, 2]);
  box('lip', Trim, [-2, 2, -2], [2, 3, -1]);
  if (detail >= 2) box('clasp', Weapon, [-1, end, -1], [1, end + 0.5, -0.5]);
  facet(layer, detail, end, Helmet);
};

export const structure: Shape = (layer, { size }, detail) => {
  const { box, pair } = layer;
  const end = 3 + size;
  box('root', Armor, [-2, 1, -1], [2, 2, 1]);
  pair('strut', Frame, [1, 2, -1], [2, end - 1, 1]);
  box('bow', Trim, [-2, end - 1, -1], [2, end, 1]);
  if (detail >= 2) pair('lug', Helmet, [1, 1.5, 1], [1.5, 2.5, 1.5]);
  facet(layer, detail, end, Weapon);
};

export const utility: Shape = (layer, { size }, detail) => {
  const { box, pair } = layer;
  const end = 2 + size;
  box('panel', Armor, [-1, 1, -1], [1, end, 1]);
  pair('tabs', Frame, [1, 1, -1], [2, 2, 0]);
  box('handle', Trim, [-1, end - 1, 1], [1, end, 2]);
  if (detail >= 2) pair('indicator', Eye, [0.5, end, 0], [1, end + 0.5, 0.5]);
  facet(layer, detail, end, Weapon);
};
