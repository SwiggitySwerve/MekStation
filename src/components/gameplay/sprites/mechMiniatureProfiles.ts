/**
 * Mech miniature profiles — pure presentation choices for the tactical-map
 * piece: which silhouette family to draw, how big to draw it, and which team
 * palette to paint it with.
 *
 * Nothing here reads or changes game data. The profile comes from the
 * token's weight bucket and archetype, and — only when the display name
 * starts with a known chassis family word — a chassis-specific silhouette.
 * Fog-redacted tokens carry the name "Hidden contact", which matches no
 * family, so they fall back to the weight profile.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 *        §Side Tint and Selection Ring
 */

import type { ChassisArchetype, SpriteWeightBucket } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';

import { EXTRA_SIDE_LOOKS, type ExtraSide } from '../sideLook';

/** Silhouette family drawn for a biped (humanoid or LAM) miniature. */
export enum MiniatureProfile {
  /** Light jump scout: slim, pointed cockpit, twin jump jets. */
  Scout = 'scout',
  /** Armless bird-legged light walker with a central pod hull. */
  Strider = 'strider',
  /** Balanced medium with a shoulder launcher and short pauldrons. */
  Trooper = 'trooper',
  /** Heavy brawler: broad chest, angled pauldrons, heavy forearms. */
  Brawler = 'brawler',
  /** Flat wide hull with forward gun nacelles and a dorsal cannon. */
  Gunship = 'gunship',
  /** Heavy with large launcher racks flanking a sunken cockpit. */
  MissileCarrier = 'missile-carrier',
  /** Assault: hulking, block pauldrons, reactor hump, twin barrels. */
  Juggernaut = 'juggernaut',
}

const WEIGHT_DEFAULT_PROFILE: Record<SpriteWeightBucket, MiniatureProfile> = {
  light: MiniatureProfile.Scout,
  medium: MiniatureProfile.Trooper,
  heavy: MiniatureProfile.Brawler,
  assault: MiniatureProfile.Juggernaut,
};

/**
 * Chassis family word (lower-case, first word of the display name) → drawn
 * silhouette family. Presentation only; unknown names use the weight default.
 */
const CHASSIS_FAMILY_PROFILE: Readonly<Record<string, MiniatureProfile>> = {
  wasp: MiniatureProfile.Scout,
  stinger: MiniatureProfile.Scout,
  spider: MiniatureProfile.Scout,
  jenner: MiniatureProfile.Scout,
  locust: MiniatureProfile.Strider,
  wolverine: MiniatureProfile.Trooper,
  griffin: MiniatureProfile.Trooper,
  centurion: MiniatureProfile.Trooper,
  marauder: MiniatureProfile.Gunship,
  warhammer: MiniatureProfile.Gunship,
  rifleman: MiniatureProfile.Gunship,
  catapult: MiniatureProfile.MissileCarrier,
  archer: MiniatureProfile.MissileCarrier,
  longbow: MiniatureProfile.MissileCarrier,
  atlas: MiniatureProfile.Juggernaut,
  banshee: MiniatureProfile.Juggernaut,
  awesome: MiniatureProfile.Juggernaut,
  battlemaster: MiniatureProfile.Juggernaut,
};

/**
 * Drawn scale of the piece by weight. Geometry is authored at 1; these fill
 * the 78-unit footprint base so the piece reads at 38-65px.
 */
const WEIGHT_SCALE: Record<SpriteWeightBucket, number> = {
  light: 1.15,
  medium: 1.25,
  heavy: 1.35,
  assault: 1.42,
};

/** Quads splay their legs to the corners, so they draw a little smaller. */
const QUAD_SCALE = 0.88;

export interface IMiniatureProfileInput {
  readonly name?: string;
  readonly weight: SpriteWeightBucket;
  readonly archetype: ChassisArchetype;
}

/**
 * Accessory kit bolted onto a silhouette family, so siblings that share a
 * family and weight still read apart. Generic shapes only, not replicas.
 */
export enum MiniatureKit {
  /** The family's own default accessories. */
  Standard = 'standard',
  /** Swept back fins and a head crest. */
  Fins = 'fins',
  /** Shoulder launcher pod, backpack and a long forearm barrel. */
  Pods = 'pods',
}

/** Chassis family word → accessory kit. Unknown names use Standard. */
const CHASSIS_FAMILY_KIT: Readonly<Record<string, MiniatureKit>> = {
  wasp: MiniatureKit.Fins,
  stinger: MiniatureKit.Pods,
};

function chassisFamilyWord(name: string | undefined): string | undefined {
  return (name ?? '').trim().split(/\s+/)[0]?.toLowerCase() || undefined;
}

/** Resolve the accessory kit for a miniature from its display name. */
export function resolveMiniatureKit(input: {
  readonly name?: string;
}): MiniatureKit {
  const family = chassisFamilyWord(input.name);
  return (family && CHASSIS_FAMILY_KIT[family]) || MiniatureKit.Standard;
}

/** Resolve the silhouette family for a biped miniature. */
export function resolveMiniatureProfile(
  input: IMiniatureProfileInput,
): MiniatureProfile {
  const family = chassisFamilyWord(input.name);
  const named = family ? CHASSIS_FAMILY_PROFILE[family] : undefined;
  // A LAM always needs arms and a torso to carry its wings.
  if (named === MiniatureProfile.Strider && input.archetype === 'lam') {
    return WEIGHT_DEFAULT_PROFILE[input.weight];
  }
  return named ?? WEIGHT_DEFAULT_PROFILE[input.weight];
}

export function miniatureScale(
  weight: SpriteWeightBucket,
  archetype: ChassisArchetype,
): number {
  return WEIGHT_SCALE[weight] * (archetype === 'quad' ? QUAD_SCALE : 1);
}

// =============================================================================
// Team palette
// =============================================================================

/** Fixed paint that does not come from `currentColor`. */
export interface IMiniaturePalette {
  /** Bright team accent: base rim, facing marker, stripes. */
  readonly accent: string;
  /** Lit visor / sensor glow. */
  readonly visor: string;
  /** Dark keyline around the whole piece. */
  readonly keyline: string;
  /** Footprint base plate. */
  readonly base: string;
}

const KEYLINE = '#0a0f1c';
const BASE = '#1a2233';

/** One object a side: the tabletop caches paint by palette identity. */
function extraPalette(side: ExtraSide): IMiniaturePalette {
  const { color, pale } = EXTRA_SIDE_LOOKS[side];
  return { accent: color, visor: pale, keyline: KEYLINE, base: BASE };
}

const SIDE_PALETTE: Record<GameSide, IMiniaturePalette> = {
  [GameSide.Player]: {
    accent: '#38bdf8',
    visor: '#e0faff',
    keyline: KEYLINE,
    base: BASE,
  },
  [GameSide.Opponent]: {
    accent: '#ff7a2f',
    visor: '#fff3c4',
    keyline: KEYLINE,
    base: '#2a1a1a',
  },
  [GameSide.Third]: extraPalette(GameSide.Third),
  [GameSide.Fourth]: extraPalette(GameSide.Fourth),
  [GameSide.Fifth]: extraPalette(GameSide.Fifth),
  [GameSide.Sixth]: extraPalette(GameSide.Sixth),
  [GameSide.Seventh]: extraPalette(GameSide.Seventh),
  [GameSide.Eighth]: extraPalette(GameSide.Eighth),
};

const DESTROYED_PALETTE: IMiniaturePalette = {
  accent: '#6b7280',
  visor: '#2b2f36',
  keyline: KEYLINE,
  base: '#1f2328',
};

const NEUTRAL_PALETTE: IMiniaturePalette = {
  accent: '#d1d5db',
  visor: '#f8fafc',
  keyline: KEYLINE,
  base: '#222831',
};

export function miniaturePalette(input: {
  readonly side: GameSide;
  readonly isDestroyed: boolean;
  readonly hasTintOverride: boolean;
}): IMiniaturePalette {
  if (input.isDestroyed) return DESTROYED_PALETTE;
  if (input.hasTintOverride) return NEUTRAL_PALETTE;
  return SIDE_PALETTE[input.side] ?? NEUTRAL_PALETTE;
}
