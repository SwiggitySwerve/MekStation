/**
 * Ammo State Management
 * Initialization, consumption, availability checks, bin selection, totals, and queries.
 */

import type { IAmmoConstructionData } from '@/types/gameplay/AmmoTypes';
import type {
  IAmmoSlotState,
  IAmmoConsumedPayload,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  getMachineGunArrayBVGroup,
  getMechDiagnosticAmmoBVGroup,
  getNativeAmmoBVGroup,
} from '@/utils/construction/battleValueAmmo';
import { currentEquipmentId } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import { torpedoMount } from '@/utils/gameplay/underwaterAttacks';
import { RecentCache } from '@/utils/recentCache';

import type { IAmmoConsumeResult } from './types';

const WEAPON_TYPE_SPELLINGS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:auto-cannon|autocannon|ac)-?(\d+)$/, 'ac-$1'],
  [/^semi-guided-lrm-?(\d+)$/, 'lrm-$1'],
  [/^lrm-?(\d+)-semi-guided$/, 'lrm-$1'],
  [/^sg-lrm-?(\d+)$/, 'lrm-$1'],
  [/^lrm-?(\d+)$/, 'lrm-$1'],
  [/^srm-?(\d+)$/, 'srm-$1'],
  [/^mrm-?(\d+)$/, 'mrm-$1'],
  [/^atm-?(\d+)$/, 'atm-$1'],
  [/^mml-?(\d+)$/, 'mml-$1'],
  [/^(?:ultra-ac|uac)-?(\d+)$/, 'uac-$1'],
  [/^(?:rotary-ac|rac)-?(\d+)$/, 'rac-$1'],
  [/^lb-?(\d+)-?x-?ac$/, 'lb-$1-x-ac'],
  [/^lb-x-ac-?(\d+)$/, 'lb-$1-x-ac'],
  [/^streak-srm-?(\d+)$/, 'streak-srm-$1'],
  [/^streak-lrm-?(\d+)$/, 'streak-lrm-$1'],
  [/^improved-atm-?(\d+)$/, 'iatm-$1'],
  [/^primitive-prototype-autocannon-?(\d+)$/, 'ac-$1-primitive'],
  [/^prototype-ultra-autocannon-?(\d+)$/, 'uac-$1'],
  // A linked array's name ends in its number of guns.
  [/^((?:light-|heavy-)?machine-gun)-array(?:-\d)?$/, '$1'],
  [/^machine-gun$/, 'machine-gun'],
  [/^mg$/, 'machine-gun'],
  [/^gauss-rifle$/, 'gauss-rifle'],
  [/^clams(?:-ammo)?$/, 'ams'],
  [/^(?:ams|isams)(?:-ammo)?$/, 'ams'],
  [/^anti-missile-system(?:-ammo)?$/, 'ams'],
  [/^narc(?:-missile)?-beacon$/, 'narc'],
  [/^i-narc(?:-launcher)?$/, 'inarc'],
  [/^inarc(?:-launcher)?$/, 'inarc'],
];

/** Imported designs bring their own names, so only the names in use are kept. */
const normalizedWeaponTypes = new RecentCache<string>(2_000);

/**
 * Normalize weapon/ammo keys that arrive as catalog ids (`ac-20`),
 * record-sheet names (`AC/20`), or construction spellings (`LRM 20`).
 * Clan-prefixed keys normalize to `clan-*`. `ammunitionTypeOf` decides which
 * bins feed a weapon.
 */
export function normalizeAmmoWeaponType(weaponType: string): string {
  const known = normalizedWeaponTypes.get(weaponType);
  if (known !== undefined) return known;
  const normalized = readAmmoWeaponType(weaponType);
  normalizedWeaponTypes.set(weaponType, normalized);
  return normalized;
}

function readAmmoWeaponType(weaponType: string): string {
  const raw = currentEquipmentId(weaponType).toLowerCase().trim();
  const compact = raw.replace(/[^a-z0-9]+/g, '');
  if (
    /^(?:cl|clan)?plasmacannon(?:ammo)?$/.test(compact) ||
    compact === 'plasmacannonclan' ||
    compact === 'plasmacannonclanammo'
  ) {
    return 'clan-plasma-cannon';
  }
  if (/^(?:is)?plasmarifle(?:ammo)?$/.test(compact)) {
    return 'plasma-rifle';
  }

  const clanPrefixed =
    /(?:^|\s|\()clan(?:\)|\s|-|$)|^cl[\s-]/.test(raw) ||
    /^clams(?:[\s-]*ammo)?$/.test(raw);
  const innerSphereStripped = raw.replace(/^is[\s-]+/, '');
  const clanStripped = innerSphereStripped
    .replace(/\(clan\)/g, '')
    .replace(/^clan[\s-]+/, '')
    .replace(/^cl[\s-]+/, '');
  let normalized = clanStripped
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  for (const [pattern, replacement] of WEAPON_TYPE_SPELLINGS) {
    if (pattern.test(normalized)) {
      normalized = normalized.replace(pattern, replacement);
      break;
    }
  }

  return clanPrefixed && !normalized.startsWith('clan-')
    ? `clan-${normalized}`
    : normalized;
}

interface IAmmunitionType {
  /** MegaMek's ammunition type and rack size, `LRM:20`. */
  readonly group: string;
  /** The missile of an MML or the round of an LB-X, when the key names one. */
  readonly round?: string;
}

/** The ammunition of one kind of LB-X round, `lb-10-x-cluster`. */
export function lbxRoundType(rack: number, round: 'slug' | 'cluster'): string {
  return `lb-${rack}-x-${round}`;
}

/** An LB-X bin that does not name cluster rounds holds slugs. */
const LBX_GROUP = /^AC_LBX(?:_THB)?:/;

/** An iNarc bin that does not name its pod holds homing pods. */
const INARC_GROUP = /^INARC:/;

const ammunitionTypes = new Map<string, IAmmunitionType>();

/**
 * MegaMek feeds a weapon from any bin of its ammunition type and rack size,
 * Clan or Inner Sphere (AmmoType.isAmmoValid, AmmoType.java:17147-17155,
 * 48fcb2f64). Weapons and bins arrive under catalog ids, record-sheet names
 * and registry ids, so both sides go through the owner of those identities.
 * A key without a known type matches only its own spelling.
 */
function ammunitionTypeOf(key: string): IAmmunitionType {
  const known = ammunitionTypes.get(key);
  if (known) return known;
  const normalized = normalizeAmmoWeaponType(key);
  let group: string | undefined;
  // Vehicle mounts arrive as registry ids, `clheavymg-registry`.
  for (const candidate of [normalized, key, key.replace(/-registry$/, '')]) {
    group ??=
      getNativeAmmoBVGroup(candidate) ??
      getMachineGunArrayBVGroup(candidate) ??
      getMechDiagnosticAmmoBVGroup(candidate);
  }
  const round = (
    LBX_GROUP.test(group ?? '')
      ? /(slug|cluster)/
      : INARC_GROUP.test(group ?? '')
        ? /(homing|explosive|haywire|nemesis|ecm)/
        : /^mml-?\d+.*(lrm|srm)/
  ).exec(normalized)?.[1];
  const type: IAmmunitionType = {
    group: group ?? normalized,
    ...(round ? { round } : {}),
  };
  ammunitionTypes.set(key, type);
  return type;
}

/**
 * The bins a weapon draws from, in the order it draws. A one-shot launcher has
 * its own round and takes no other (Entity.java:5117-5175 and 5455-5460,
 * 48fcb2f64); every other weapon takes any bin of its type, a bin chosen for it
 * (`ammoFeedChoice.ts`) first, then the exact spelling.
 */
export function binsFor(
  ammoState: Readonly<Record<string, IAmmoSlotState>>,
  weaponType: string,
  weaponId?: string,
): readonly IAmmoSlotState[] {
  const bins = Object.values(ammoState);
  if (weaponId !== undefined) {
    const own = bins.filter((bin) => bin.weaponId === weaponId);
    if (own.length > 0) return own;
  }
  const type =
    (weaponId && mountAmmoWeaponType(weaponId)?.ammoWeaponType) || weaponType;
  const normalized = normalizeAmmoWeaponType(type);
  const exact: IAmmoSlotState[] = [];
  const sameType: IAmmoSlotState[] = [];
  for (const bin of bins) {
    if (bin.weaponId !== undefined) continue;
    if (normalizeAmmoWeaponType(bin.weaponType) === normalized) exact.push(bin);
    else if (isSameAmmunition(type, bin.weaponType)) sameType.push(bin);
  }
  const all = [...exact, ...sameType];
  const chosen = (bin: IAmmoSlotState) =>
    weaponId !== undefined && bin.feeds?.includes(weaponId) === true;
  return [...all.filter(chosen), ...all.filter((bin) => !chosen(bin))];
}

const PRIMITIVE_AC_MOUNT = /(?:^|-)ac-(\d+)p(?:-\d+)?$/i;

/**
 * The ammunition of a mount that is named as the gun it otherwise is: a
 * torpedo launcher, or the primitive autocannon `ac-10p`, which MegaMek feeds
 * primitive rounds only (ISAC10Primitive.java:73, AmmoType.isAmmoValid,
 * AmmoType.java:17147-17155). Takes a catalog id or a battle mount id.
 */
export function mountAmmoWeaponType(
  mountId: string,
): { readonly ammoWeaponType: string } | undefined {
  const rack = PRIMITIVE_AC_MOUNT.exec(mountId)?.[1];
  return rack
    ? { ammoWeaponType: `ac-${rack}-primitive` }
    : torpedoMount(mountId);
}

/** Whether a bin of any of these types feeds the weapon, spent or not. */
export function hasBinFor(
  ammoState: Readonly<Record<string, IAmmoSlotState>>,
  weaponTypes: readonly string[],
  weaponId?: string,
): boolean {
  return weaponTypes.some(
    (type) => binsFor(ammoState, type, weaponId).length > 0,
  );
}

/**
 * Missiles that come loose, counted one by one, for any standard rack of their
 * family: `srm-inferno`, `lrm-fragmentation`.
 */
const LOOSE_MISSILES = /^(lrm|srm)-(?:fragmentation|inferno|tandem-charge)$/;

/** The family of rack that fires the bin's loose missiles, `LRM` or `SRM`. */
export function looseMissiles(
  bin: Pick<IAmmoSlotState, 'weaponType'>,
): string | undefined {
  return LOOSE_MISSILES.exec(
    normalizeAmmoWeaponType(bin.weaponType),
  )?.[1]?.toUpperCase();
}

/** Loose inferno missiles, counted one by one, for any standard SRM rack. */
export function isLooseInfernoBin(
  bin: Pick<IAmmoSlotState, 'weaponType'>,
): boolean {
  return normalizeAmmoWeaponType(bin.weaponType) === 'srm-inferno';
}

/** A coolant pod, which no weapon draws from (`coolantPods.ts`). */
export function isCoolantPodBin(
  bin: Pick<IAmmoSlotState, 'weaponType'>,
): boolean {
  return bin.weaponType.includes('coolant-pod');
}

/** Whether the bin holds infernos, loose or for one size of rack. */
export function isInfernoBin(
  bin: Pick<IAmmoSlotState, 'weaponType' | 'munition'>,
): boolean {
  return bin.munition === 'inferno' || isLooseInfernoBin(bin);
}

export type AtmRound = 'he' | 'er' | 'iiw' | 'imp';

/**
 * The round of an ATM bin that does not hold standard ones: High-Explosive or
 * Extended-Range, and for an improved ATM also Improved Inferno or Improved
 * Magnetic Pulse (AmmoType.java:7722,7847, MegaMek 48fcb2f64). The bin's own
 * type names it, `clan-ammo-iatm-3-iiw`.
 */
export function atmRound(
  bin: Pick<IAmmoSlotState, 'weaponType'>,
): AtmRound | undefined {
  const round = /atm-?\d+-(he|er|iiw|imp)(?![a-z])/i.exec(bin.weaponType)?.[1];
  return round?.toLowerCase() as AtmRound | undefined;
}

/**
 * Tubes of a standard launcher of this family; a Streak launcher fires none of
 * the loose missiles.
 */
function tubesOf(family: string, weaponType: string): number | undefined {
  const [type, tubes] = ammunitionTypeOf(weaponType).group.split(':');
  return type === family && tubes ? Number(tubes) : undefined;
}

/** What one round of a weapon takes from this bin: a missile for each tube. */
function takenPerRound(
  bin: Pick<IAmmoSlotState, 'weaponType'>,
  weaponType: string,
): number {
  const family = looseMissiles(bin);
  return family ? (tubesOf(family, weaponType) ?? 1) : 1;
}

/** Rounds a weapon can still fire from a bin; a part of a salvo is none. */
export function roundsInBin(
  bin: Pick<IAmmoSlotState, 'weaponType' | 'remainingRounds' | 'dump'>,
  weaponType: string,
): number {
  // Nothing fires from a bin that is dumping (ComputeToHitIsImpossible.java:189).
  if (bin.dump === 'dumping') return 0;
  return Math.floor(bin.remainingRounds / takenPerRound(bin, weaponType));
}

/**
 * The round the bin holds as modes tell rounds apart: `slug` or `cluster`, the
 * missile of an MML, an iNarc pod; none for any other bin.
 */
export function heldRound(binType: string): string | undefined {
  const type = ammunitionTypeOf(binType);
  return (
    type.round ??
    (LBX_GROUP.test(type.group)
      ? 'slug'
      : INARC_GROUP.test(type.group)
        ? 'homing'
        : undefined)
  );
}

/** Whether the bin's ammunition fits the weapon. */
function isSameAmmunition(weaponType: string, binType: string): boolean {
  const family = looseMissiles({ weaponType: binType });
  if (family) return tubesOf(family, weaponType) !== undefined;
  const a = ammunitionTypeOf(weaponType);
  const b = ammunitionTypeOf(binType);
  const held = heldRound(binType);
  return a.group === b.group && (!a.round || !held || a.round === held);
}

/** Whether the weapon can draw from this bin. */
export function drawsFromBin(
  weapon: { readonly id: string; readonly ammoWeaponType?: string },
  bin: Pick<IAmmoSlotState, 'weaponType' | 'weaponId'>,
): boolean {
  if (bin.weaponId !== undefined) return bin.weaponId === weapon.id;
  return isSameAmmunition(
    weapon.ammoWeaponType ?? weapon.id.replace(/-\d+$/, ''),
    bin.weaponType,
  );
}

/**
 * Initialize ammo bin state from unit construction data at game start.
 * Each ton of ammo becomes a separate bin.
 */
export function initializeAmmoState(
  constructionData: readonly IAmmoConstructionData[],
): Record<string, IAmmoSlotState> {
  const ammoState: Record<string, IAmmoSlotState> = {};

  for (const data of constructionData) {
    ammoState[data.binId] = {
      binId: data.binId,
      weaponType: data.weaponType,
      location: data.location,
      remainingRounds: data.maxRounds,
      maxRounds: data.maxRounds,
      isExplosive: data.isExplosive,
      ...(data.weaponId !== undefined ? { weaponId: data.weaponId } : {}),
    };
  }

  return ammoState;
}

/**
 * Consume ammunition for a weapon firing.
 * Finds the first non-empty, non-destroyed bin matching the weapon type.
 */
export function consumeAmmo(
  ammoState: Record<string, IAmmoSlotState>,
  unitId: string,
  weaponType: string,
  rounds: number = 1,
  weaponId?: string,
): IAmmoConsumeResult | null {
  const bin = findAvailableAmmoBin(ammoState, weaponType, weaponId);
  if (!bin) return null;

  const newRemainingRounds = Math.max(0, bin.remainingRounds - rounds);

  const updatedAmmoState: Record<string, IAmmoSlotState> = {
    ...ammoState,
    [bin.binId]: {
      ...bin,
      remainingRounds: newRemainingRounds,
    },
  };

  const event: IAmmoConsumedPayload = {
    unitId,
    binId: bin.binId,
    weaponType,
    roundsConsumed: rounds,
    roundsRemaining: newRemainingRounds,
  };

  return {
    updatedAmmoState,
    event,
    success: true,
  };
}

/**
 * Spend the rounds of one shot, going on to the next bin when one runs dry.
 * Returns one result for each bin drawn from; none when there is no round.
 */
export function consumeShotAmmo(
  ammoState: Record<string, IAmmoSlotState>,
  unitId: string,
  weaponType: string,
  rounds: number,
  weaponId?: string,
): readonly IAmmoConsumeResult[] {
  const results: IAmmoConsumeResult[] = [];
  let left = rounds;
  let state = ammoState;
  while (left > 0) {
    const bin = findAvailableAmmoBin(state, weaponType, weaponId);
    if (!bin) break;
    const drawn = Math.min(left, roundsInBin(bin, weaponType));
    const result = consumeAmmo(
      state,
      unitId,
      weaponType,
      drawn * takenPerRound(bin, weaponType),
      weaponId,
    );
    if (!result) break;
    results.push(result);
    state = result.updatedAmmoState;
    left -= drawn;
  }
  return results;
}

/**
 * Check if a weapon has ammo available to fire.
 * Energy weapons always return true (no ammo required).
 */
export function hasAmmoForWeapon(
  ammoState: Record<string, IAmmoSlotState>,
  weaponType: string,
  isEnergyWeapon: boolean = false,
  weaponId?: string,
): boolean {
  if (isEnergyWeapon) return true;
  return findAvailableAmmoBin(ammoState, weaponType, weaponId) !== null;
}

/**
 * Find the first non-empty ammo bin matching a weapon type.
 */
export function findAvailableAmmoBin(
  ammoState: Record<string, IAmmoSlotState>,
  weaponType: string,
  weaponId?: string,
): IAmmoSlotState | null {
  return (
    binsFor(ammoState, weaponType, weaponId).find(
      (bin) => roundsInBin(bin, weaponType) > 0,
    ) ?? null
  );
}

/**
 * Get total remaining ammo across the bins of one weapon type, or of several
 * (the modes of one weapon), counting a bin once.
 */
export function getTotalAmmo(
  ammoState: Record<string, IAmmoSlotState>,
  weaponTypes: string | readonly string[],
  weaponId?: string,
): number {
  const types = typeof weaponTypes === 'string' ? [weaponTypes] : weaponTypes;
  const rounds = new Map(
    types.flatMap((type) =>
      binsFor(ammoState, type, weaponId).map(
        (bin) => [bin.binId, roundsInBin(bin, type)] as const,
      ),
    ),
  );
  return [...rounds.values()].reduce((total, count) => total + count, 0);
}

/**
 * Bins feeding a weapon, matched by the canonical normalization. The
 * weapon's catalog id is tried first (exact family ids like `ac-20`),
 * then its display name (`AC/20`) — engine ids can carry mount suffixes
 * the id-normalization keeps, so the name is the reliable fallback.
 */
export function binsFeedingWeapon(
  ammoState: Readonly<Record<string, IAmmoSlotState>>,
  weapon: { readonly id: string; readonly name: string },
): readonly IAmmoSlotState[] {
  const byId = binsFor(ammoState, weapon.id, weapon.id);
  return byId.length > 0 ? byId : binsFor(ammoState, weapon.name);
}

/** Whether the bin this weapon would draw from now holds such rounds. */
export function drawsMunition(
  ammoState: Readonly<Record<string, IAmmoSlotState>> | undefined,
  weapon: { readonly id: string; readonly name?: string },
  munition: NonNullable<IAmmoSlotState['munition']>,
): boolean {
  // The bin it draws from is one of these, so most units need no search.
  if (
    !ammoState ||
    !Object.values(ammoState).some((bin) => bin.munition === munition)
  )
    return false;
  return (
    findAvailableAmmoBin(ammoState, weapon.name ?? weapon.id, weapon.id)
      ?.munition === munition
  );
}
