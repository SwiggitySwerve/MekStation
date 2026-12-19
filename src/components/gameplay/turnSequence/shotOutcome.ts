// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import {
  GameEventType,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IGameEvent,
  type IHexCoordinate,
  type ITerrainChangedPayload,
  type IToHitModifier,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { rollMargin } from '../rollReadout';
import { readShotCover, type IShotCover } from '../shotCover';
export { ShotCoverKind, type IShotCover } from '../shotCover';

/**
 * What a resolved shot meant for the viewer, read only from events they
 * already hold. Nothing here rerolls, recomputes to-hit, or rebuilds a
 * withheld location.
 */
export enum ShotOutcomeKind {
  Hit = 'hit',
  /** The roll passed, but cover in front of the target took the hit. */
  CoverAbsorbed = 'cover-absorbed',
  /** The roll would have hit without the target's cover modifiers. */
  NearMiss = 'near-miss',
  Miss = 'miss',
  /** The roll passed, no hit was recorded, and nothing shows cover took it. */
  NoDamage = 'no-damage',
}

/** A recorded strength change in the cover that absorbed the shot. */
export interface IShotCoverDamage {
  readonly hex: IHexCoordinate;
  readonly label: string;
  readonly before?: number;
  readonly after?: number;
  readonly destroyed: boolean;
}

export interface IShotOutcome {
  readonly kind: ShotOutcomeKind;
  /** Target-side cover modifiers from this shot's own declaration. */
  readonly cover: readonly IShotCover[];
  /** Roll minus target number, when both were delivered. */
  readonly margin?: number;
  readonly coverDamage?: IShotCoverDamage;
  readonly label: string;
  readonly detail?: string;
}

function isFullShot(payload: unknown): payload is IAttackResolvedPayload {
  const shot = payload as Partial<IAttackResolvedPayload>;
  return (
    typeof shot.attackerId === 'string' && typeof shot.weaponId === 'string'
  );
}

/** The shot's one matching declaration; none when it is missing or ambiguous. */
function declaredModifiers(
  events: readonly IGameEvent[],
  resolved: IGameEvent,
  shot: IAttackResolvedPayload,
): readonly IToHitModifier[] {
  const matches = events.filter((event) => {
    if (event.turn !== resolved.turn || event.sequence >= resolved.sequence)
      return false;
    if (event.type !== GameEventType.AttackDeclared) return false;
    const declared = event.payload as IAttackDeclaredPayload;
    return (
      declared?.attackerId === shot.attackerId &&
      declared.targetId === shot.targetId &&
      Array.isArray(declared.weapons) &&
      declared.weapons.includes(shot.weaponId)
    );
  });
  if (matches.length !== 1) return [];
  const declared = matches[0].payload as IAttackDeclaredPayload;
  const weapon = Array.isArray(declared.weaponAttacks)
    ? declared.weaponAttacks.find((w) => w?.weaponId === shot.weaponId)
    : undefined;
  const toHit = weapon?.toHitNumber ?? declared.toHitNumber;
  if (toHit !== shot.toHitNumber) return [];
  const terms: readonly IToHitModifier[] | undefined =
    weapon?.modifiers ?? declared.modifiers;
  // An incomplete imported breakdown cannot establish which cover mattered.
  if (
    !Array.isArray(terms) ||
    !terms.every(
      (term) =>
        typeof term?.name === 'string' &&
        typeof term.source === 'string' &&
        Number.isFinite(term.value) &&
        (term.description === undefined ||
          typeof term.description === 'string'),
    )
  )
    return [];
  return terms;
}

function spotterLost(
  events: readonly IGameEvent[],
  index: number,
  shot: IAttackResolvedPayload,
): boolean {
  const turn = events[index].turn;
  return events.slice(0, index).some((event) => {
    if (event.turn !== turn) return false;
    if (event.type !== GameEventType.IndirectFireSpotterLost) return false;
    const lost = event.payload as { attackerId?: string; weaponId?: string };
    return (
      lost?.attackerId === shot.attackerId && lost.weaponId === shot.weaponId
    );
  });
}

function strength(terrain: string | undefined) {
  return terrainFeaturesFromString(terrain ?? '').filter(
    (feature) =>
      typeof feature.constructionFactor === 'number' &&
      Number.isFinite(feature.constructionFactor),
  );
}

/** Only the cover change recorded immediately after this shot, by its attacker. */
function coverDamageAfter(
  events: readonly IGameEvent[],
  index: number,
  shot: IAttackResolvedPayload,
): IShotCoverDamage | undefined {
  const next = events[index + 1];
  if (next?.type !== GameEventType.TerrainChanged) return undefined;
  if (next.turn !== events[index].turn) return undefined;
  const change = next.payload as ITerrainChangedPayload;
  if (change.reason !== 'damageable_cover_hit') return undefined;
  if (change.sourceUnitId !== shot.attackerId) return undefined;
  const before = strength(change.previousTerrain);
  const one = before.length === 1 ? before[0] : undefined;
  const label = one?.type === TerrainType.Building ? 'Building' : 'Cover';
  if (!one) return { hex: change.hex, label, destroyed: false };
  const after = strength(change.terrain).filter((f) => f.type === one.type);
  if (after.length > 1)
    return {
      hex: change.hex,
      label,
      before: one.constructionFactor,
      destroyed: false,
    };
  return {
    hex: change.hex,
    label,
    before: one.constructionFactor,
    after: after[0]?.constructionFactor,
    destroyed: after.length === 0,
  };
}

const coverText = (cover: readonly IShotCover[]) =>
  cover.map((c) => `${c.label} +${c.value}`).join(', ');

function coverDamageText(damage: IShotCoverDamage): string {
  if (damage.before === undefined) return `${damage.label} damaged`;
  if (damage.destroyed) return `${damage.label} ${damage.before} → destroyed`;
  if (damage.after === undefined) return `${damage.label} damaged`;
  return `${damage.label} ${damage.before} → ${damage.after}`;
}

/**
 * Classify the AttackResolved event at `index` in the viewer's event list.
 * Cover context is attached only when exactly one declaration matches the
 * shot's attacker, target, weapon and target number; a fog-redacted shot
 * falls back to its outcome alone.
 */
export function shotOutcome(
  events: readonly IGameEvent[],
  index: number,
): IShotOutcome {
  const event = events[index];
  const payload = event.payload as IAttackResolvedPayload;
  const full = isFullShot(payload);
  const { roll, toHitNumber: toHit, hit } = payload;
  const {
    entries: cover,
    absorbing,
    openTargetNumber,
  } = readShotCover(
    toHit,
    full ? declaredModifiers(events, event, payload) : undefined,
  );
  const margin = rollMargin(roll, toHit);

  if (hit) {
    return {
      kind: ShotOutcomeKind.Hit,
      cover,
      margin,
      label: 'Hit',
      ...(cover.length
        ? { detail: `Through ${coverText(cover).toLowerCase()}` }
        : {}),
    };
  }
  if (margin !== undefined && margin >= 0) {
    const coverDamage = full
      ? coverDamageAfter(events, index, payload)
      : undefined;
    if (
      full &&
      !spotterLost(events, index, payload) &&
      (coverDamage || absorbing.length)
    ) {
      return {
        kind: ShotOutcomeKind.CoverAbsorbed,
        cover,
        margin,
        label: 'Stopped by cover',
        ...(coverDamage ? { coverDamage } : {}),
        detail: coverDamage
          ? coverDamageText(coverDamage)
          : `${absorbing[0].label} absorbed the hit`,
      };
    }
    return {
      kind: ShotOutcomeKind.NoDamage,
      cover,
      margin,
      label: 'No damage',
      detail: 'The roll met the target but no hit was recorded',
    };
  }
  if (
    margin !== undefined &&
    openTargetNumber !== undefined &&
    roll >= openTargetNumber
  ) {
    return {
      kind: ShotOutcomeKind.NearMiss,
      cover,
      margin,
      label: 'Near miss',
      detail: `${coverText(cover)} raised ${openTargetNumber}+ to ${toHit}+`,
    };
  }
  return {
    kind: ShotOutcomeKind.Miss,
    cover,
    margin,
    label: 'Miss',
    ...(margin !== undefined ? { detail: `Short by ${-margin}` } : {}),
  };
}
