/**
 * How a finished co-op battle counts on the campaign it was launched from.
 *
 * Pure rules over the saved record, so any device holding it comes to the
 * same answer. Whether a battle already counted is decided by its match id in
 * the record's `processedBattleIds`, never by which machine asks.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IBattleResultRecordedPayload } from '@/types/campaign/CampaignSync';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot';

import { settledRoster } from '@/lib/campaign/battle/settledRoster';
import { withoutLapsedCommanders } from '@/lib/campaign/campaignForces';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { isContractClosurePayment } from '@/lib/campaign/processors/contractClosure';
import {
  planBattleOutcome,
  type IBattleOutcomePlan,
} from '@/lib/campaign/processors/planBattleOutcome';
import { battleResultForSide } from '@/types/gameplay/BattleResult';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

/**
 * A hosted battle names its units by their roster ids. `crews` is the match's
 * record of who was aboard each vehicle at launch; an outcome that already
 * names its units keeps them.
 */
export function withRosterUnits(
  outcome: IAppliedCombatOutcome,
  crews: Readonly<Record<string, readonly string[]>> = {},
): IAppliedCombatOutcome {
  if (outcome.unitManifest) return outcome;
  return {
    ...outcome,
    unitManifest: Object.fromEntries(
      outcome.unitDeltas
        .filter((delta) => delta.side === GameSide.Player)
        .map(({ unitId }) => {
          const crewIds = crews[unitId];
          return [
            unitId,
            { rosterUnitId: unitId, ...(crewIds && { crewIds }) },
          ];
        }),
    ),
  };
}

export interface ICoopBattlePlan {
  readonly body: SerializedCampaignBody;
  readonly roster: readonly ICampaignRosterEntry[];
  readonly plan: IBattleOutcomePlan;
}

/**
 * The record's body with `outcome` applied by the planner every battle uses.
 * Salvage and repairs follow with the next campaign day, as they do when the
 * host's browser applies the battle. A unit sold since the launch is not
 * brought back. Throws when the battle cannot be put on the record as a whole.
 */
export function planCoopBattle(
  record: SerializedCampaign,
  outcome: IAppliedCombatOutcome,
  pilots: readonly IPilot[],
  nowIso: string,
): ICoopBattlePlan {
  if (!record.body.rosterProjection)
    throw new Error('The campaign record has no roster');
  return planSavedBattle(record, withRosterUnits(outcome), pilots, nowIso);
}

/**
 * Apply a waiting result with the manifest the browser will actually read.
 * Only a hosted mission can assume its unit ids are roster ids. An older
 * campaign without a roster still counts the battle with no roster patches.
 */
export function planSavedBattle(
  record: SerializedCampaign,
  outcome: IAppliedCombatOutcome,
  pilots: readonly IPilot[],
  nowIso: string,
): ICoopBattlePlan {
  const { body } = record;
  const old = body.rosterProjection;
  const before = old?.pilots.map(deserializeRosterEntry) ?? [];
  const units = old?.units ?? [];
  const plan = planBattleOutcome({
    campaign: deserializeCampaignBody(body),
    outcome,
    roster: before,
    units,
    pilots,
    nowIso,
    writesVault: true,
  });
  const roster = before.map((pilot) => ({
    ...pilot,
    ...plan.pilotPatches.get(pilot.pilotId),
  }));
  const next = serializeCampaign({
    ...plan.campaign,
    forces: withoutLapsedCommanders(
      plan.campaign.forces,
      {
        units,
        pilots: roster,
        vaultPilot: (id) => pilots.find((pilot) => pilot.id === id) ?? null,
      },
      nowIso,
    ),
  });
  return {
    body: {
      ...body,
      ...next,
      rosterProjection:
        old && settledRoster(old, roster, plan.summary.unitsUpdated, next),
    },
    roster,
    plan,
  };
}

/**
 * The battles `after` counts and `before` did not, each with its result, the final
 * payments and the pilot experience that came with them. Two battles saved
 * together report the experience twice and the pay once.
 */
export function newBattleResults(
  before: SerializedCampaignBody,
  after: SerializedCampaignBody,
): readonly IBattleResultRecordedPayload[] {
  const counted = new Set(before.processedBattleIds ?? []);
  const battles = (after.processedBattleIds ?? []).filter(
    (id) => !counted.has(id),
  );
  if (battles.length === 0) return [];
  const known = new Set(before.finances.transactions.map(({ id }) => id));
  const contractPay = after.finances.transactions
    .filter(({ id }) => !known.has(id) && isContractClosurePayment(id))
    .reduce((total, { amount }) => total + amount, 0);
  const earned = new Map(
    before.rosterProjection?.pilots.map((pilot) => [
      pilot.pilotId,
      pilot.campaignXpEarned,
    ]),
  );
  const pilots = (after.rosterProjection?.pilots ?? [])
    .filter(
      ({ pilotId, campaignXpEarned }) =>
        campaignXpEarned > (earned.get(pilotId) ?? 0),
    )
    .map(({ pilotId, xp, campaignXpEarned }) => ({
      pilotId,
      xp,
      campaignXpEarned,
    }));
  return battles.map((battleId, index) => {
    const outcome = after.recentlyAppliedOutcomes?.find(
      ({ matchId }) => matchId === battleId,
    );
    return {
      battleId,
      ...(outcome && { result: battleResultForSide(outcome.report.winner) }),
      contractPay: index === 0 ? contractPay : 0,
      pilots,
    };
  });
}

/** The roster changes a battle result carries, keyed by pilot id. */
export function experiencePatches({
  pilots,
}: IBattleResultRecordedPayload): ReadonlyMap<
  string,
  Pick<ICampaignRosterEntry, 'xp' | 'campaignXpEarned'>
> {
  return new Map(
    pilots.map(({ pilotId, xp, campaignXpEarned }) => [
      pilotId,
      { xp, campaignXpEarned },
    ]),
  );
}
