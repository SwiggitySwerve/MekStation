/**
 * Offline comparison for future battles. Evidence comes from an independently
 * verified archive, never a campaign body, participant, or submitted replay.
 * The producer stamp alone cannot distinguish the builds which wrote version 2.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/to-hit-resolution/spec.md
 */
import { z } from 'zod';

import { MAX_WOUNDS } from '@/constants/PilotConstants';
import { FiringArc } from '@/types/gameplay/HexGridInterfaces';
import {
  DEFAULT_HOUSE_RULES,
  type RangedRules,
} from '@/types/gameplay/HouseRules';
import { HISTORICAL_BATTLE_SOURCE } from '@/utils/gameplay/battleOpening';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import { resolveRecordedMekHit } from '@/utils/gameplay/gameSessionAttackResolution.hitLocation';
import { calculatePilotWoundModifier } from '@/utils/gameplay/toHit/damageModifiers';
import {
  isTargetEligibleForMekCoverDefense,
  resolveTargetCoverDefenseModifiers,
} from '@/utils/gameplay/toHit/targetCoverDefense';

export interface ICampaignArchiveIdentity {
  readonly campaignId: string;
  readonly instanceId: string;
  /** Exact bytes of the backed-up campaigns.payload before migration. */
  readonly sourceSha256: string;
}

type Measurement = number | string | boolean;
export type RuleComparison = 'equivalent' | 'different' | 'unknown';

/** Use the same calculations as an attack, including the declared modifiers
 * passed through to resolution. No synthetic match is created or saved. */
export function measureBattleBehavior(
  rules: RangedRules,
): Record<string, Measurement> {
  const observed: Record<string, Measurement> = {};
  for (let wounds = 0; wounds <= MAX_WOUNDS; wounds++) {
    observed['wounds:' + wounds] =
      calculatePilotWoundModifier(wounds, rules.rangedPenaltyPerWound)?.value ??
      0;
  }
  const both = [false, true];
  for (const targetProne of both)
    for (const partialCover of both)
      for (const hullDown of both) {
        const path = [
          targetProne ? 'prone' : 'standing',
          partialCover ? 'covered' : 'open',
          hullDown ? 'hull-down' : 'normal',
        ].join(':');
        const defense = resolveTargetCoverDefenseModifiers({
          rules,
          partialCover,
          hullDown,
          targetProne,
        });
        observed[path + ':defense'] = defense.totalModifier;
        observed[path + ':replaced'] = defense.hullDownReplacedPartialCover;
        for (const firingArc of Object.values(FiringArc))
          for (let total = 2; total <= 12; total++) {
            const key = path + ':' + firingArc + ':' + total;
            const first = Math.min(6, total - 1);
            const result = resolveRecordedMekHit({
              rules,
              eligible: isTargetEligibleForMekCoverDefense({ targetProne }),
              hullDown,
              modifiers: defense.appliedModifiers,
              firingArc,
              diceRoller: () => {
                let die = 0;
                return roll2d6(() => (die++ === 0 ? first : total - first));
              },
            });
            observed[key + ':location'] = result.hitLocationResult.location;
            observed[key + ':absorbed'] = result.absorbedByPartialCover;
          }
      }
  return observed;
}

const archivedBuild = z.strictObject({
  campaignId: z.string().min(1),
  instanceId: z.string().min(1),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  verifiedBuild: z.string().regex(/^[a-f0-9]{40}$/),
  observations: z.unknown().optional(),
});
const expected = Object.freeze(measureBattleBehavior(DEFAULT_HOUSE_RULES));
const names = Object.keys(expected);

export function compareBattleBehavior(
  source: ICampaignArchiveIdentity,
  externalEvidence: unknown,
): RuleComparison {
  const parsed = archivedBuild.safeParse(externalEvidence);
  if (!parsed.success) return 'unknown';
  const { campaignId, instanceId, sourceSha256, verifiedBuild, observations } =
    parsed.data;
  if (
    campaignId !== source.campaignId ||
    instanceId !== source.instanceId ||
    sourceSha256 !== source.sourceSha256
  )
    return 'unknown';
  // Verified from toHit/calculate.ts:185–193 and gameSessionAttackResolution.hit.ts:116–137 at this SHA.
  if (verifiedBuild === HISTORICAL_BATTLE_SOURCE) return 'different';
  if (
    !observations ||
    typeof observations !== 'object' ||
    Array.isArray(observations) ||
    Object.keys(observations).length !== names.length
  )
    return 'unknown';
  let same = true;
  for (const name of names) {
    if (!Object.hasOwn(observations, name)) return 'unknown';
    const value = Reflect.get(observations, name);
    if (
      typeof value !== typeof expected[name] ||
      (typeof value === 'number' && !Number.isSafeInteger(value)) ||
      value === ''
    )
      return 'unknown';
    if (value !== expected[name]) same = false;
  }
  return same ? 'equivalent' : 'different';
}
