// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import type { IAttackResolvedPayload, IHitGroup } from '@/types/gameplay';

import { shotWeaponName } from '@/lib/gameplay/battleWeaponNames';

export {
  mountKey,
  revealedWeaponNames,
  shotWeaponName,
} from '@/lib/gameplay/battleWeaponNames';

import { humanLocation } from '../damageFeedback';
import { rollComparison } from '../rollReadout';
import { ShotOutcomeKind, type IShotOutcome } from './shotOutcome';

/** `: 11 damage (5 to right torso, 6 to left arm)`, one entry per location. */
function formatHitGroups(groups: readonly IHitGroup[]): string {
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
  return `: ${landed} damage (${places.join(', ')})`;
}

/**
 * Fog-redacted hits may omit damage or location, so only the carried
 * fields are shown.
 */
export function formatAttackHitDetail(payload: {
  readonly damage?: number;
  readonly location?: string;
  readonly hitGroups?: readonly IHitGroup[];
  readonly targetHeat?: number;
}): string {
  const heat = payload.targetHeat ? `, +${payload.targetHeat} heat` : '';
  if (payload.hitGroups?.length)
    return `${formatHitGroups(payload.hitGroups)}${heat}`;
  const location = payload.location ? humanLocation(payload.location) : '';
  if (payload.damage === undefined)
    return location ? `: ${location}${heat}` : '';
  return `: ${payload.damage} damage${location ? ` to ${location}` : ''}${heat}`;
}

export function attackSentence(
  payload: IAttackResolvedPayload,
  names: Readonly<Record<string, string>>,
  weaponNames: Readonly<Record<string, string>>,
  /** Event-backed outcome; only a cover-absorbed shot changes the verb. */
  outcome?: Pick<IShotOutcome, 'kind'>,
): string {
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
  const head = `${weapon} ${verb}${target ? ` ${target}` : absorbed ? ' the target' : ''}${roll}`;
  if (!payload.hit) return `${head}${arc}`;
  return `${head}${formatAttackHitDetail(payload)}${arc}`;
}
