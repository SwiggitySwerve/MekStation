/** What a finished co-op mission left, for the campaign that launched it. */
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import { readOpponentNewPrices } from '@/lib/campaign/battle/soloSettlementDesign';
import { withRosterUnits } from '@/lib/campaign/coop/coopBattleResult';
import {
  currentCoopMissionMatch,
  type ICoopMissionBattle,
} from '@/lib/campaign/coop/coopMissionMatchId';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { itemAt } from '@/utils/indexed';

import { readEffectiveCommittedEvents } from './matchCompletion';

/**
 * The outcome of a co-op mission: the battle from its committed events, and
 * the opposing designs' new prices from the designs those events record, else
 * the catalog. Each deployed unit is named with the crew it launched with.
 * Asking again gives the same answer. Undefined for any other
 * match, and for a mission that is unfinished or was closed without an ending.
 */
export async function readCoopMissionOutcome(
  store: IMatchStore,
  meta: IMatchMeta,
): Promise<IAppliedCombatOutcome | undefined> {
  if (!meta.coopMission || meta.status !== 'completed') return undefined;
  const events = await readEffectiveCommittedEvents(store, meta.matchId);
  if (!events || !hasCommittedGameEnded(events)) return undefined;
  const session = hydrateGameSessionFromEvents(meta.matchId, [...events]);
  const outcome = deriveCombatOutcome(session, {
    contractId: meta.config.contractId ?? undefined,
    scenarioId: meta.config.scenarioId ?? undefined,
    capturedAt: itemAt(events, events.length - 1).timestamp,
  });
  // The campaign day runs in the host's browser, which cannot read designs
  // there and then, so the prices travel with the outcome.
  const prices = readOpponentNewPrices(session.units, outcome.unitDeltas);
  return withRosterUnits(
    { ...outcome, opponentNewPrices: prices },
    meta.coopMission.crewIds,
  );
}

/** The stored match of a mission's battle, past those closed without a result. */
export const readCurrentCoopMission = (
  store: IMatchStore,
  battle: ICoopMissionBattle,
): ReturnType<typeof currentCoopMissionMatch<IMatchMeta>> =>
  currentCoopMissionMatch<IMatchMeta>(
    battle,
    (matchId) =>
      store.getMatchMeta(matchId).catch((error: unknown) => {
        if (isMatchNotFound(error)) return null;
        throw error;
      }),
    async (meta) =>
      meta.status === 'completed' &&
      !(await readCoopMissionOutcome(store, meta)),
  );
