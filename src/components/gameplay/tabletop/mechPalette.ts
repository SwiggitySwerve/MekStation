/**
 * Tabletop mech paint — derives the faceted material colours from the
 * existing miniature team palette, so side colour has one owner.
 *
 */

import type { GameSide } from '@/types/gameplay';

import {
  miniaturePalette,
  type IMiniaturePalette,
} from '@/components/gameplay/sprites/mechMiniatureProfiles';

import type { IMechMaterialPalette } from './mechMesh';

import { type MiniaturePaint, paintColors } from '../miniatureAssets/paint';
import { MechPartMaterial } from './mechKitParts';
import {
  mixTabletopColor as mix,
  tabletopChannels,
  tabletopHex,
} from './tabletopColor';

const IVORY = '#f3eee4';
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
 */
export function sculptPalette(
  side: GameSide,
  wrecked: boolean,
): IMechMaterialPalette {
  const team = miniaturePalette({
    side,
    isDestroyed: false,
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

/** Keep only the latest color pair per live team palette while the picker moves. */
const painted = new WeakMap<IMechMaterialPalette, IMechMaterialPalette>();

export function paintedPalette(
  side: GameSide,
  wrecked: boolean,
  choice: MiniaturePaint,
): IMechMaterialPalette {
  const base = sculptPalette(side, wrecked);
  if (wrecked || choice.kind === 'team') return base;
  const colors = paintColors(choice);
  if (!colors) return base;

  const last = painted.get(base);
  if (
    last &&
    last[MechPartMaterial.Armor] === colors.armor &&
    last[MechPartMaterial.Trim] === colors.trim
  )
    return last;
  const palette = {
    ...base,
    [MechPartMaterial.Armor]: colors.armor,
    [MechPartMaterial.Trim]: colors.trim,
  };
  painted.set(base, palette);
  return palette;
}
