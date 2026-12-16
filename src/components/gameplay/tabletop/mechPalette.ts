/**
 * Tabletop mech paint — derives the faceted material colours from the
 * existing miniature team palette, so side colour has one owner.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Side Tint and Selection Ring
 */

import type { IMiniaturePalette } from '@/components/gameplay/sprites/mechMiniatureProfiles';

import type { IMechMaterialPalette } from './mechMesh';

import { MechPartMaterial } from './mechKit';

const GUNMETAL = '#4a5468';
const WEAPON = '#2a303c';
const IVORY = '#f3eee4';
const GLINT = '#fffdf6';

function mix(a: string, b: string, t: number): string {
  const ch = (hex: string, shift: number): number =>
    (parseInt(hex.slice(1, 7), 16) >> shift) & 255;
  const part = (shift: number): string =>
    Math.round(ch(a, shift) * (1 - t) + ch(b, shift) * t)
      .toString(16)
      .padStart(2, '0');
  return `#${part(16)}${part(8)}${part(0)}`;
}

/**
 * Armour carries the team hue, limbs and frame stay dark gunmetal for
 * contrast, the helmet is a light ivory tinted toward the team and the eye
 * is a saturated half-and-half of the lit visor and team colours, glowing
 * against the dark visor recess so the near-white glint still pops on it.
 */
export function mechMaterialPalette(
  team: IMiniaturePalette,
): IMechMaterialPalette {
  return {
    [MechPartMaterial.Armor]: mix(team.accent, '#1b2433', 0.18),
    [MechPartMaterial.Trim]: mix(team.accent, '#ffffff', 0.28),
    [MechPartMaterial.Frame]: mix(GUNMETAL, team.base, 0.25),
    [MechPartMaterial.Helmet]: mix(IVORY, team.accent, 0.14),
    [MechPartMaterial.Eye]: mix(team.visor, team.accent, 0.5),
    [MechPartMaterial.Weapon]: WEAPON,
    [MechPartMaterial.Glint]: GLINT,
  };
}
