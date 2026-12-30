import type { IAttackResolvedPayload, IHitGroup } from '@/types/gameplay';

import { shotWeaponName } from '@/lib/battle-session/battleWeaponNames';

import { humanLocation } from '../damageFeedback';
import { damageLocationShortLabel } from '../effects/damageEffectHelpers';
import { rollComparison } from '../rollReadout';
import { ShotOutcomeKind, type IShotOutcome } from './shotOutcome';

/** One entry per location. Cover is listed but does not count as landed. */
function hitGroups(groups: readonly IHitGroup[]) {
  const byPlace = new Map<string, number>();
  for (const { location, damage } of groups) {
    const place = location
      ? `to ${humanLocation(location)}`
      : 'stopped by cover';
    byPlace.set(place, (byPlace.get(place) ?? 0) + damage);
  }
  const landed = groups.reduce(
    (sum, group) => sum + (group.location ? group.damage : 0),
    0,
  );
  const places = [...byPlace].map(([place, damage]) => `${damage} ${place}`);
  return { damage: landed, places: places.join(', ') };
}

interface IHitDetail {
  readonly damage?: number;
  readonly location?: string;
  readonly hitGroups?: readonly IHitGroup[];
  readonly targetHeat?: number;
}

/** Fog-redacted hits may omit damage or location. Never fill in either. */
function hitDetail(payload: IHitDetail, placement: 'inline' | 'heading') {
  const groups = payload.hitGroups?.length
    ? hitGroups(payload.hitGroups)
    : undefined;
  const damage = groups?.damage ?? payload.damage;
  const heat = payload.targetHeat ? `+${payload.targetHeat} heat` : '';
  const place =
    groups?.places ?? (payload.location ? humanLocation(payload.location) : '');
  if (damage === undefined && !place) return {};
  if (placement === 'heading' || damage === undefined) {
    const detail = [place, heat].filter(Boolean).join(', ');
    return { damage, impact: detail || undefined };
  }
  const where = groups ? ` (${place})` : place ? ` to ${place}` : '';
  return { impact: `${damage} damage${where}${heat ? `, ${heat}` : ''}` };
}

export function formatAttackHitDetail(payload: IHitDetail): string {
  const { impact } = hitDetail(payload, 'inline');
  return impact ? `: ${impact}` : '';
}

export interface IAttackSummary {
  readonly weapon: string;
  readonly action: string;
  readonly roll: string;
  readonly detail: string;
  readonly impact?: string;
  /** Only present when the heading takes the total out of the sentence. */
  readonly damage?: number;
}

export function attackSummary(
  payload: IAttackResolvedPayload,
  names: Readonly<Record<string, string>>,
  weaponNames: Readonly<Record<string, string>>,
  /** Event-backed outcome; only a cover-absorbed shot changes the verb. */
  outcome?: Pick<IShotOutcome, 'kind'>,
  placement: 'inline' | 'heading' = 'inline',
): IAttackSummary {
  const weapon = payload.weaponId
    ? shotWeaponName(weaponNames, payload.attackerId, payload.weaponId)
    : 'Unidentified shot';
  const target = names[payload.targetId];
  const roll = rollComparison(payload.roll, payload.toHitNumber);
  const arc = payload.attackerArc ? `, ${payload.attackerArc} arc` : '';
  const absorbed = outcome?.kind === ShotOutcomeKind.CoverAbsorbed;
  const verb = payload.hit
    ? 'hit'
    : absorbed
      ? 'struck cover shielding'
      : 'missed';
  const action = `${weapon} ${verb}${target ? ` ${target}` : absorbed ? ' the target' : ''}`;
  const detail = payload.hit ? hitDetail(payload, placement) : undefined;
  return {
    weapon,
    action,
    roll,
    detail: `${detail?.impact ? `: ${detail.impact}` : ''}${arc}`,
    impact: detail?.impact,
    damage: detail?.damage,
  };
}

/** A group stopped by cover has no location to mark on the target. */
export function shotLocationCodes(shot: IAttackResolvedPayload): string {
  if (!shot.hit) return '';
  const places = shot.hitGroups?.length
    ? shot.hitGroups.map((group) => group.location)
    : [shot.location];
  const codes = places.flatMap((place) =>
    place ? [damageLocationShortLabel(place) ?? humanLocation(place)] : [],
  );
  return [...new Set(codes)].join(', ');
}

export function attackSentence(
  payload: IAttackResolvedPayload,
  names: Readonly<Record<string, string>>,
  weaponNames: Readonly<Record<string, string>>,
  outcome?: Pick<IShotOutcome, 'kind'>,
): string {
  const { action, roll, detail } = attackSummary(
    payload,
    names,
    weaponNames,
    outcome,
  );
  return action + roll + detail;
}
