/**
 * The battles only this browser's copy of a campaign has, when the player
 * takes the server's version after a save conflict. Their results wait for
 * review again there and count once, as for a corrected battle
 * (`battleCorrection.ts`). Everything else of the local copy is given up.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IMission } from '@/types/campaign/Mission';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { lostBattleIds } from '@/types/campaign/BattleCorrection';

import {
  battleOfResult,
  linkBattleEncounter,
  waitingResult,
} from '../contracts/contractBattles';
import { countableOutcome, withOpenManifests } from './battleCorrection';

export interface IBattlesOnlyHere {
  /** The results the server's version can take, the applied ones first. */
  readonly kept: readonly IAppliedCombatOutcome[];
  /**
   * The battles it cannot: it has another result for the same contract battle,
   * or this copy no longer holds the result it applied.
   */
  readonly lost: readonly string[];
}

const missionOf = (
  campaign: ICampaign,
  { contractId }: IAppliedCombatOutcome,
): IMission | undefined => campaign.missions.get(contractId ?? '');

/** The server's entry for the contract battle that `outcome` decided here. */
function sameBattleOn(
  server: ICampaign,
  here: ICampaign,
  outcome: IAppliedCombatOutcome,
) {
  const local = battleOfResult(missionOf(here, outcome), outcome);
  const mission = missionOf(server, outcome);
  return battleOfResult(mission, outcome, local?.id);
}

export function battlesOnlyHere(
  here: ICampaign,
  server: ICampaign,
): IBattlesOnlyHere {
  const waitingThere = server.pendingBattleOutcomes ?? [];
  const known = new Set([
    ...(server.processedBattleIds ?? []),
    ...waitingThere.map(({ matchId }) => matchId),
    ...lostBattleIds(server),
  ]);
  const results = new Map<string, IAppliedCombatOutcome>(
    [
      ...(here.recentlyAppliedOutcomes ?? []).map((one) =>
        countableOutcome(one),
      ),
      ...(here.pendingBattleOutcomes ?? []),
    ].map((outcome) => [outcome.matchId, outcome]),
  );
  const kept = [...results.values()].filter((outcome) => {
    if (known.has(outcome.matchId)) return false;
    const battle = sameBattleOn(server, here, outcome);
    return !battle?.matchId && !(battle && waitingResult(battle, waitingThere));
  });
  const keptIds = new Set(kept.map(({ matchId }) => matchId));
  const ids = new Set([...(here.processedBattleIds ?? []), ...results.keys()]);
  return {
    kept,
    lost: [...ids].filter((id) => !known.has(id) && !keptIds.has(id)),
  };
}

/**
 * The server's campaign with those results waiting, each with the unit list of
 * its launch and the encounter its contract battle was fought in. The same
 * object when there are none.
 */
export function withBattlesOnlyHere(
  server: ICampaign,
  here: ICampaign,
): ICampaign {
  const { kept } = battlesOnlyHere(here, server);
  if (kept.length === 0) return server;
  const { outcomes, manifests } = withOpenManifests(
    {
      battleUnitManifests: server.battleUnitManifests,
      currentDate: server.currentDate.toISOString(),
    },
    kept,
  );
  const missions = new Map(server.missions);
  const units = { ...manifests };
  for (const outcome of kept) {
    const launched = here.battleUnitManifests?.[outcome.matchId];
    if (launched) units[outcome.matchId] ??= launched;
    const mission = missions.get(outcome.contractId ?? '');
    const encounterId = battleOfResult(
      missionOf(here, outcome),
      outcome,
    )?.encounterId;
    const battle = sameBattleOn(server, here, outcome);
    if (mission && battle && encounterId)
      missions.set(
        mission.id,
        linkBattleEncounter(mission, battle.id, encounterId),
      );
  }
  return {
    ...server,
    missions,
    battleUnitManifests: units,
    pendingBattleOutcomes: [
      ...(server.pendingBattleOutcomes ?? []),
      ...outcomes,
    ],
  };
}
