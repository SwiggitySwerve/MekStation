import {
  GameEventType,
  type AttackVisualCategory,
  type IGameEvent,
} from '@/types/gameplay';
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';
import { strikesNobody } from '@/utils/gameplay/chainWhipHold';

import {
  firstPositiveInteger,
  isBallisticKey,
  isEnergyKey,
  isErKey,
  isLaserKey,
  isMissileKey,
  isPhysicalKey,
  isPulseKey,
  isRotaryKey,
  isUltraKey,
  missileTubeCount,
  physicalMetadata,
} from './weaponEffectClassifiers';
import {
  ATTACK_EFFECT_COLORS,
  ATTACK_EFFECT_DURATIONS_MS,
  WEAPON_EFFECT_FALLBACK_CASES,
  attackImpactDelayMs,
  type AttackEffectPrimitiveKind,
  type AttackEffectPayloadHints,
  type AttackWeaponEffectPayload,
  type PhysicalAttackEffectPayload,
  type WeaponEffectDescriptor,
} from './weaponEffectDescriptors';

export {
  ATTACK_EFFECT_COLORS,
  WEAPON_EFFECT_FALLBACK_CASES,
  attackImpactDelayMs,
};
export type {
  AttackEffectPayloadHints,
  AttackWeaponEffectPayload,
  PhysicalAttackEffectPayload,
  WeaponEffectDescriptor,
} from './weaponEffectDescriptors';

/** The category of each weapon of the official catalog, by its id. */
const CATALOG_CATEGORIES: ReadonlyMap<unknown, unknown> = new Map(
  WEAPON_CATALOG_FILES.flatMap((file) => file.items ?? []).map((item) => [
    item.id,
    item.category,
  ]),
);

export function resolveWeaponEffect(
  payload: AttackWeaponEffectPayload,
): WeaponEffectDescriptor {
  const fallbackKey = fallbackWeaponKey(payload);
  return describeEffect(
    payload,
    normalizeWeaponKey(payload.visualSubtype ?? fallbackKey),
    categoryFromCatalog(payload) ?? categoryFromWeaponKey(fallbackKey),
  );
}

/**
 * The category the catalog gives a weapon; a battle names a mount
 * `<attacker>-<catalog id>-<count>`. Null for one it does not list.
 */
function categoryFromCatalog({
  attackerId,
  weaponId,
}: AttackWeaponEffectPayload): AttackVisualCategory | null {
  if (!weaponId) return null;
  const mount = attackerId ? weaponId.replace(`${attackerId}-`, '') : weaponId;
  const uncounted = mount.replace(/-\d+$/, '');
  const id = CATALOG_CATEGORIES.has(uncounted) ? uncounted : mount;
  switch (CATALOG_CATEGORIES.get(id)) {
    case 'Ballistic':
    case 'Artillery':
      return 'ballistic';
    case 'Missile':
      return 'missile';
    case 'Energy':
      return isLaserKey(id) ? 'laser' : 'energy';
    default:
      return null;
  }
}

export function resolvePhysicalAttackEffect(
  payload: PhysicalAttackEffectPayload,
): WeaponEffectDescriptor {
  const subtype = normalizeWeaponKey(
    payload.visualSubtype ??
      payload.weaponName ??
      payload.weaponType ??
      payload.attackType,
  );
  return describeEffect(payload, subtype, 'physical');
}

/**
 * Build the descriptor for a payload: the category it names, else the given
 * one, then its colour, projectile count and stagger.
 */
function describeEffect(
  payload: AttackWeaponEffectPayload | PhysicalAttackEffectPayload,
  subtype: string,
  fallbackCategory: AttackVisualCategory,
): WeaponEffectDescriptor {
  const explicitCategory = normalizeCategory(
    payload.visualCategory ?? payload.weaponCategory ?? payload.category,
  );
  const category = explicitCategory ?? fallbackCategory;
  const projectileCount = projectileCountFor(payload, subtype, category);

  return buildDescriptor({
    category,
    subtype,
    color: colorFor(payload, subtype, category),
    projectileCount,
    staggerMs: staggerMsFor(payload, subtype, category, projectileCount),
  });
}

export function resolveAttackEventEffect(
  event: IGameEvent,
): WeaponEffectDescriptor | null {
  if (event.type === GameEventType.AttackResolved) {
    return resolveWeaponEffect(event.payload as AttackWeaponEffectPayload);
  }

  if (event.type === GameEventType.PhysicalAttackResolved) {
    const strike = event.payload as PhysicalAttackEffectPayload;
    return strikesNobody(strike) ? null : resolvePhysicalAttackEffect(strike);
  }

  return null;
}

export function normalizeWeaponKey(value: string | undefined): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .replace(/\s*\((?:r|rear|clan|is|omnipod)\)\s*/g, ' ')
    .replace(/\//g, '-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

function buildDescriptor(params: {
  readonly category: AttackVisualCategory;
  readonly subtype: string;
  readonly color: string;
  readonly projectileCount: number;
  readonly staggerMs: number;
}): WeaponEffectDescriptor {
  const physical = physicalMetadata(params.subtype);
  const primitive = primitiveForCategory(params.category);
  return {
    category: params.category,
    primitive,
    visualSubtype: params.subtype || params.category,
    color: params.color,
    impactColor:
      params.category === 'physical'
        ? ATTACK_EFFECT_COLORS.physicalImpactRed
        : ATTACK_EFFECT_COLORS.impactWhite,
    projectileCount: params.projectileCount,
    staggerMs: params.staggerMs,
    durationMs: ATTACK_EFFECT_DURATIONS_MS[params.category],
    ringStrokeWidth: physical.ringStrokeWidth,
    showArc: physical.showArc,
    originShockwave: physical.originShockwave,
  };
}

function fallbackWeaponKey(payload: AttackWeaponEffectPayload): string {
  return normalizeWeaponKey(
    payload.weaponName ?? payload.weaponType ?? payload.weaponId,
  );
}

function normalizeCategory(
  value: AttackVisualCategory | string | undefined,
): AttackVisualCategory | null {
  const normalized = normalizeWeaponKey(value);
  if (normalized === 'laser') return 'laser';
  if (normalized === 'missile') return 'missile';
  if (normalized === 'ballistic') return 'ballistic';
  if (normalized === 'physical') return 'physical';
  if (normalized === 'energy') return 'energy';

  if (normalized.includes('energy')) return 'energy';
  if (normalized.includes('missile')) return 'missile';
  if (normalized.includes('ballistic')) return 'ballistic';
  if (normalized.includes('physical')) return 'physical';

  return null;
}

function categoryFromWeaponKey(key: string): AttackVisualCategory {
  if (isPhysicalKey(key)) return 'physical';
  if (isMissileKey(key)) return 'missile';
  if (isBallisticKey(key)) return 'ballistic';
  if (isLaserKey(key)) return 'laser';
  if (isEnergyKey(key)) return 'energy';
  return 'energy';
}

function primitiveForCategory(
  category: AttackVisualCategory,
): AttackEffectPrimitiveKind {
  switch (category) {
    case 'missile':
      return 'missile';
    case 'ballistic':
      return 'tracer';
    case 'physical':
      return 'shockwave';
    case 'laser':
    case 'energy':
      return 'laser';
  }
}

function colorFor(
  payload: AttackEffectPayloadHints,
  key: string,
  category: AttackVisualCategory,
): string {
  if (payload.visualColor) {
    return payload.visualColor;
  }

  if (category === 'missile') {
    return ATTACK_EFFECT_COLORS.missileYellow;
  }
  if (category === 'ballistic') {
    return ATTACK_EFFECT_COLORS.ballisticCyan;
  }
  if (category === 'physical') {
    return ATTACK_EFFECT_COLORS.physicalWhite;
  }
  if (isErKey(key)) {
    return ATTACK_EFFECT_COLORS.laserErRedOrange;
  }
  if (isPulseKey(key)) {
    return ATTACK_EFFECT_COLORS.laserPulseIr;
  }
  if (category === 'energy') {
    return ATTACK_EFFECT_COLORS.energyGreen;
  }

  return ATTACK_EFFECT_COLORS.laserGreen;
}

function projectileCountFor(
  payload: AttackEffectPayloadHints & { readonly projectileCount?: number },
  key: string,
  category: AttackVisualCategory,
): number {
  const eventCount = firstPositiveInteger([
    payload.projectileCount,
    payload.totalProjectiles,
    payload.projectilesFired,
    payload.salvoSize,
    payload.burstCount,
  ]);
  if (eventCount !== null) return eventCount;

  if (category === 'missile') {
    return missileTubeCount(key);
  }
  if (category === 'ballistic') {
    if (isRotaryKey(key)) return 5;
    if (isUltraKey(key)) return 2;
  }
  return 1;
}

function staggerMsFor(
  payload: AttackEffectPayloadHints,
  key: string,
  category: AttackVisualCategory,
  projectileCount: number,
): number {
  const eventStagger = firstPositiveInteger([
    payload.staggerMs,
    payload.visualStaggerMs,
    payload.projectileStaggerMs,
  ]);
  if (eventStagger !== null) return eventStagger;

  if (projectileCount <= 1) return 0;
  if (category === 'missile') return 30;
  if (category === 'ballistic') {
    if (isUltraKey(key)) return 80;
    if (isRotaryKey(key)) return 40;
  }

  return 0;
}
