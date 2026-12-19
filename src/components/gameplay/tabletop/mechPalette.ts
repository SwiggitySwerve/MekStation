/**
 * Tabletop mech paint — derives the faceted material colours from the
 * existing miniature team palette, so side colour has one owner.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Side Tint and Selection Ring
 */

import type { GameSide } from '@/types/gameplay';

import {
  miniaturePalette,
  type IMiniaturePalette,
} from '@/components/gameplay/sprites/mechMiniatureProfiles';

import type { IMechMaterialPalette } from './mechMesh';

import { MechPartMaterial } from './mechKitParts';
import {
  mixTabletopColor as mix,
  tabletopChannels,
  tabletopHex,
} from './tabletopColor';

const GUNMETAL = '#4a5468';
const WEAPON = '#2a303c';
const IVORY = '#f3eee4';
const GLINT = '#fffdf6';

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

const GRAPHITE = '#343d4b';
const STEEL = '#4b515c';
const DEAD_GLASS = '#1c2129';
const enamels = new WeakMap<IMiniaturePalette, IMechMaterialPalette>();
const wrecks = new WeakMap<IMiniaturePalette, IMechMaterialPalette>();

/** Compress the bright UI accent into a pigment range. Lower the middle
 * channel a little to keep lit blue and orange from washing out. */
function pigment(accent: string) {
  const channels = tabletopChannels(accent);
  const low = Math.min(...channels);
  const span = Math.max(...channels) - low;
  return (lightness: number, chroma: number) =>
    tabletopHex(
      channels.map(
        (value) =>
          lightness +
          Math.min(chroma, span) *
            (((value - low) / (span || 1)) ** 1.24 - 0.5),
      ),
    );
}

/** The same enamel, hardware and dead glass in the editor and both boards.
 * Team accents stay on the rim. A wreck keeps only a trace of its original hue.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
export function sculptPalette(
  side: GameSide,
  wrecked: boolean,
): IMechMaterialPalette {
  const team = miniaturePalette({
    side,
    isDestroyed: false,
    hasTintOverride: false,
  });
  const cache = wrecked ? wrecks : enamels;
  const existing = cache.get(team);
  if (existing) return existing;
  const enamel = pigment(team.accent);
  const [r, g, b] = tabletopChannels(team.accent);
  const pale = Math.max(r, g, b) - Math.min(r, g, b) < 40;
  const palette = {
    [MechPartMaterial.Armor]: wrecked
      ? enamel(107, 17)
      : enamel(pale ? 168 : 112, 144),
    [MechPartMaterial.Trim]: wrecked
      ? enamel(128, 20)
      : enamel(pale ? 194 : 153, 135),
    [MechPartMaterial.Frame]: mix(
      GRAPHITE,
      wrecked ? '#101318' : team.base,
      0.15,
    ),
    [MechPartMaterial.Helmet]: wrecked
      ? mix(IVORY, '#2a2c30', 0.5)
      : mix(mix(IVORY, team.accent, 0.05), GRAPHITE, 0.16),
    [MechPartMaterial.Eye]: wrecked
      ? DEAD_GLASS
      : mix(team.visor, team.accent, 0.3),
    [MechPartMaterial.Weapon]: wrecked ? mix(STEEL, '#15181d', 0.3) : STEEL,
    [MechPartMaterial.Glint]: wrecked
      ? DEAD_GLASS
      : mix('#ffffff', team.visor, 0.5),
  };
  cache.set(team, palette);
  return palette;
}
