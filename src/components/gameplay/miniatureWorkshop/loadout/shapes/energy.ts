/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial } from '../../../tabletop/mechKitParts';
import { facet, type Shape } from './relief';

const { Armor, Trim, Frame, Weapon, Eye, Helmet, Glint } = MechPartMaterial;

// The two swept wings stand proud of the bright centre from either side.
export const ppc: Shape = ({ box, pair }, { size, variant }, detail) => {
  const end = 4 + size + (variant === 'er' ? 1 : variant === 'snub' ? -1 : 0);
  box('pod', Armor, [-1, 1, -1], [1, 3, 1]);
  box('crown', Trim, [-1, 1, 1], [1, 3, 2]);
  box('bridge', Weapon, [-1, 3, -1], [1, end, 1]);
  box('crystal', Eye, [-1, end, -1], [1, end + 1, 1]);
  pair('wing', Frame, [1, end - 1, -1], [2, end + 2, 1]);
  pair('wing-tip', Trim, [1, end + 2, -1], [2, end + 3, 1]);
  if (detail >= 2) {
    pair('stream', Eye, [1, end, 1], [1.5, end + 2, 1.5]);
    pair('spark', Helmet, [1, end + 3, -0.5], [1.5, end + 3.5, 0.5]);
  }
  if (detail === 4) {
    pair('tracer', Glint, [1, end + 3.5, -0.25], [1.25, end + 3.75, 0.25]);
    box('core', Glint, [-0.5, end + 1, -0.25], [0.5, end + 1.25, 0.25]);
  }
};

export const laser: Shape = (layer, { size, variant }, detail) => {
  const { box, pair } = layer;
  const end = 2 + 2 * size + (variant === 'er' ? 1 : 0);
  box('mantle', Armor, [-2, 1, -1], [2, 1 + size, 1]);
  box('spine', Trim, [-1, 1, 1], [1, 2 + size, 2]);
  box('prism', Frame, [-1, 1 + size, -1], [1, end - 1, 1]);
  box('lens', Eye, [-1, end - 1, -1], [1, end, 1]);
  if (detail >= 2)
    pair('stripe', Helmet, [1, 1 + size, 0], [1.5, end - 1, 0.5]);
  if (detail === 4) pair('rim', Trim, [1, end - 0.75, -1], [1.25, end, 1]);
  facet(layer, detail, end, Helmet);
};

export const pulse: Shape = (layer, { size }, detail) => {
  const { box, pair } = layer;
  const end = 3 + size * 2;
  box('pulse', Weapon, [-1, 1, -1], [1, end, 1]);
  for (let i = 0; i <= size; i++) {
    const y = 1 + i * 2;
    pair('wave-' + i, Armor, [1, y, -1], [2, y + 1, 1]);
    box('beat-' + i, Trim, [-1, y, 1], [1, y + 1, 2]);
    if (detail >= 2)
      box('echo-' + i, Eye, [-0.5, y + 1, 1], [0.5, y + 1.5, 1.5]);
  }
  facet(layer, detail, end);
};

export const flamer: Shape = (layer, { size, variant }, detail) => {
  const { box, pair } = layer;
  const end = 3 + size + (variant === 'er' ? 1 : 0);
  box('stem', Weapon, [-1, 1, -1], [1, end - 2, 1]);
  box('fan', Armor, [-2, end - 2, -1], [2, end - 1, 1]);
  box('ember', Helmet, [-1, end - 1, -2], [1, end, 2]);
  pair('petal', Trim, [1, end - 1, 0], [2, end, 1]);
  if (detail >= 2) pair('flare', Eye, [1, end, 0], [1.5, end + 0.5, 0.5]);
  facet(layer, detail, end);
};
