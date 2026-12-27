/**
 * Correcting a battle that has already counted (Wes, 24 December 2026): the
 * campaign goes back to its save from before the battle, the corrected result
 * waits there as any finished battle does, and everything played since is
 * lost. Pure rules over saved records; the server owns the write
 * (`campaignBattleCorrection.ts`).
 *
 * A battle counts once: `processedBattleIds` decides that everywhere, so the
 * record that goes back leaves out only the battles that must count again and
 * keeps the ids of the battles it loses. A result that arrives late for one of
 * those is then ignored like any other repeat.
 */
import type {
  BattleWinner,
  IBackupRestoreRecord,
  IBattleCorrection,
  IBattleCorrectionLoss,
  IBattleCorrectionRecord,
  IBattleResultSummary,
} from '@/types/campaign/BattleCorrection';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import { MAX_WOUNDS } from '@/constants/PilotConstants';
import { readDeltaExitReason } from '@/lib/battle-session/outcome/deltaExitReason';
import { seatState } from '@/lib/campaign/personnel/vehicleCrew';
import { resolveCampaignSeed } from '@/lib/campaign/utils/campaignRng';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import {
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameEventType, GameSide } from '@/types/gameplay';

/** A correction that cannot be made; the message is for the game master. */
export class BattleCorrectionError extends Error {}

/** The ids `after` counts and `before` did not, in the order they counted. */
export function newlyCountedBattles(
  before: Pick<SerializedCampaignBody, 'processedBattleIds'>,
  after: Pick<SerializedCampaignBody, 'processedBattleIds'>,
): readonly string[] {
  const counted = new Set(before.processedBattleIds ?? []);
  return (after.processedBattleIds ?? []).filter((id) => !counted.has(id));
}

/**
 * The recorded result as it can count again: without the day it was applied
 * on, and with what the event log said written down, because a corrected
 * result must not be overruled by the log. The opening stays, which names the
 * enemy units for prisoners.
 */
export function countableOutcome(
  applied: IAppliedCombatOutcome,
  waiting?: ICombatOutcome,
): IAppliedCombatOutcome {
  const { appliedOn: _day, onlyLogCopy: _only, ...outcome } = applied;
  const source = waiting?.report.log.length ? waiting : applied;
  return {
    ...outcome,
    report: {
      ...outcome.report,
      log: source.report.log.filter(
        ({ type }) => type === GameEventType.GameCreated,
      ),
    },
    unitDeltas: outcome.unitDeltas.map((delta) => {
      const exitReason = readDeltaExitReason(source, delta);
      return exitReason === null ? delta : { ...delta, exitReason };
    }),
  };
}

/** Each outcome as it can count again, beside what still waits in `saved`. */
function countableAgain(
  saved: SerializedCampaignBody,
  outcomes: readonly IAppliedCombatOutcome[],
): IAppliedCombatOutcome[] {
  return outcomes.map((outcome) =>
    countableOutcome(
      outcome,
      saved.pendingBattleOutcomes?.find(
        ({ matchId }) => matchId === outcome.matchId,
      ),
    ),
  );
}

export function battleResultSummary(
  outcome: ICombatOutcome,
): IBattleResultSummary {
  const lost = (side: GameSide) =>
    outcome.unitDeltas.filter(
      (delta) => delta.side === side && !delta.playedBy && delta.destroyed,
    ).length;
  return {
    winner: outcome.report.winner,
    companyUnitsDestroyed: lost(GameSide.Player),
    enemyUnitsDestroyed: lost(GameSide.Opponent),
    pilotsKilled: outcome.unitDeltas.filter(
      (delta) =>
        delta.side === GameSide.Player &&
        !delta.playedBy &&
        seatState(delta.pilotState, 0).killed,
    ).length,
  };
}

/** An end that fits the winner; the recorded one stays where it does. */
function endFor(
  outcome: ICombatOutcome,
  winner: BattleWinner,
): Pick<ICombatOutcome, 'endReason'> & {
  readonly reason: ICombatOutcome['report']['reason'];
} {
  const { endReason, report } = outcome;
  const decided = [
    CombatEndReason.Destruction,
    CombatEndReason.Concede,
    CombatEndReason.ObjectiveMet,
  ].includes(endReason);
  if (winner === report.winner || (winner !== 'draw') === decided)
    return { endReason, reason: report.reason };
  return winner === 'draw'
    ? { endReason: CombatEndReason.TurnLimit, reason: 'turn_limit' }
    : { endReason: CombatEndReason.ObjectiveMet, reason: 'objective' };
}

type UnitLimits = Pick<SerializedCampaignBody, 'unitMaxStates'>;

/** Armor, structure and rounds a company unit brought, or null if unknown. */
function conditionBefore(
  delta: IUnitCombatDelta,
  outcome: IAppliedCombatOutcome,
  body: UnitLimits,
) {
  const mapped = outcome.unitManifest?.[delta.unitId];
  const rosterUnitId =
    mapped && 'rosterUnitId' in mapped ? mapped.rosterUnitId : delta.unitId;
  const whole = body.unitMaxStates?.[rosterUnitId];
  const opening = delta.openingCondition;
  const armor = opening?.armor ?? whole?.maxArmorPerLocation;
  const structure = opening?.structure ?? whole?.maxStructurePerLocation;
  const ammo = opening?.ammo ?? whole?.maxAmmoPerBin ?? delta.ammoRemaining;
  return armor && structure ? { armor, structure, ammo } : null;
}

/** Whether a destroyed unit can be corrected to have come through. */
export function canSpare(
  delta: IUnitCombatDelta,
  outcome: IAppliedCombatOutcome,
  body: UnitLimits,
): boolean {
  return (
    delta.side !== GameSide.Player ||
    conditionBefore(delta, outcome, body) !== null
  );
}

/** A company unit as it entered the battle, from its opening or its design. */
function asItEntered(
  delta: IUnitCombatDelta,
  outcome: IAppliedCombatOutcome,
  body: UnitLimits,
): IUnitCombatDelta {
  const before = conditionBefore(delta, outcome, body);
  if (!before)
    throw new BattleCorrectionError(
      'The campaign does not know the condition this unit had before the battle, so its damage cannot be taken back.',
    );
  const {
    exitReason: _exit,
    criticalHits: _hits,
    crewState: asFought,
    ...rest
  } = delta;
  return {
    ...rest,
    // The driver's roll was for the wreck this vehicle no longer is.
    ...(asFought &&
      (delta.isVehicle ? { pilotState: asFought } : { crewState: asFought })),
    destroyed: false,
    finalStatus: UnitFinalStatus.Intact,
    armorRemaining: before.armor,
    internalsRemaining: before.structure,
    destroyedLocations: delta.openingCondition?.destroyedLocations ?? [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: before.ammo,
  };
}

function withFate(
  delta: IUnitCombatDelta,
  fate: 'spared' | 'destroyed',
  outcome: IAppliedCombatOutcome,
  body: UnitLimits,
): IUnitCombatDelta {
  if (fate === 'destroyed') {
    const { exitReason: _exit, ...rest } = delta;
    return {
      ...rest,
      destroyed: true,
      finalStatus: UnitFinalStatus.Destroyed,
    };
  }
  if (delta.side === GameSide.Player) return asItEntered(delta, outcome, body);
  // It got away, so there is no wreck to salvage and nobody to capture.
  return {
    ...delta,
    destroyed: false,
    finalStatus: UnitFinalStatus.Crippled,
    exitReason: 'retreated',
  };
}

function withPilotHits(
  delta: IUnitCombatDelta,
  hits: number,
): IUnitCombatDelta {
  const before = delta.openingCondition?.pilotWounds ?? 0;
  if (!Number.isInteger(hits) || hits < before || hits > MAX_WOUNDS)
    throw new BattleCorrectionError(
      `A pilot ends the battle with ${before} to ${MAX_WOUNDS} hits.`,
    );
  const killed = hits === MAX_WOUNDS;
  return {
    ...delta,
    pilotState: {
      conscious: !killed,
      wounds: hits,
      killed,
      finalStatus: killed
        ? PilotFinalStatus.KIA
        : hits > before
          ? PilotFinalStatus.Wounded
          : PilotFinalStatus.Active,
    },
    crewState: delta.crewState ?? delta.pilotState,
  };
}

/**
 * `outcome` with the game master's changes. `body` is the save it will count
 * on, which knows what each unit can carry.
 */
export function correctedOutcome(
  outcome: IAppliedCombatOutcome,
  { winner = outcome.report.winner, units, pilotHits }: IBattleCorrection,
  body: UnitLimits,
): IAppliedCombatOutcome {
  const known = new Set(outcome.unitDeltas.map(({ unitId }) => unitId));
  for (const unitId of [
    ...Object.keys(units ?? {}),
    ...Object.keys(pilotHits ?? {}),
  ])
    if (!known.has(unitId))
      throw new BattleCorrectionError(`${unitId} did not fight this battle.`);
  const { endReason, reason } = endFor(outcome, winner);
  return {
    ...outcome,
    endReason,
    report: { ...outcome.report, winner, reason },
    unitDeltas: outcome.unitDeltas.map((delta) => {
      const fate = units?.[delta.unitId];
      const hits = pilotHits?.[delta.unitId];
      const next = fate ? withFate(delta, fate, outcome, body) : delta;
      return hits === undefined ? next : withPilotHits(next, hits);
    }),
  };
}

/** Battles launched or finished since `saved` that have not counted. */
function openSince(
  saved: SerializedCampaignBody,
  current: SerializedCampaignBody,
): readonly string[] {
  const before = new Set([
    ...Object.keys(saved.battleUnitManifests ?? {}),
    ...(saved.pendingBattleOutcomes ?? []).map(({ matchId }) => matchId),
  ]);
  return [
    ...Object.keys(current.battleUnitManifests ?? {}),
    ...(current.pendingBattleOutcomes ?? []).map(({ matchId }) => matchId),
  ].filter((id, index, all) => !before.has(id) && all.indexOf(id) === index);
}

/** The results that waited in `saved`: they wait again after going back. */
const waitingIds = (saved: SerializedCampaignBody): readonly string[] =>
  (saved.pendingBattleOutcomes ?? []).map(({ matchId }) => matchId);

/**
 * The battles that stop counting, when `current` goes back to `saved` and the
 * battles `counted` count again. One an earlier correction lost is among them:
 * its result must still find the campaign closed to it.
 */
export function battlesGone(
  saved: SerializedCampaignBody,
  current: SerializedCampaignBody,
  counted: readonly string[],
): readonly string[] {
  const reopened = new Set([...counted, ...waitingIds(saved)]);
  return [
    ...newlyCountedBattles(saved, current),
    ...openSince(saved, current),
  ].filter((id) => !reopened.has(id));
}

/**
 * What going from `current` back to `saved` takes away, when the battles
 * `counted` (the corrected one, `matchId`, among them) count again.
 */
export function battleCorrectionLoss(
  saved: SerializedCampaignBody,
  current: SerializedCampaignBody,
  counted: readonly string[],
  matchId: string,
): IBattleCorrectionLoss {
  const lostBefore = new Set(lostBattleIds(current));
  // A saved queue can hold other results applied after this battle.
  // Only a result known to have counted is a recount.
  const again = new Set(counted);
  for (const id of waitingIds(saved)) {
    if (current.processedBattleIds?.includes(id)) again.add(id);
  }
  again.delete(matchId);
  const names = <T>(
    now: readonly T[] | undefined,
    then: readonly T[] | undefined,
    id: (entry: T) => string,
    name: (entry: T) => string,
  ): readonly string[] => {
    const kept = new Set((then ?? []).map(id));
    return (now ?? []).filter((entry) => !kept.has(id(entry))).map(name);
  };
  const paid = new Set(saved.finances.transactions.map(({ id }) => id));
  return {
    backTo: saved.currentDate,
    from: current.currentDate,
    battleIds: battlesGone(saved, current, counted).filter(
      (id) => !lostBefore.has(id),
    ),
    recountedBattleIds: [...again],
    balanceChange: saved.finances.balance - current.finances.balance,
    transactions: current.finances.transactions.filter(
      ({ id }) => !paid.has(id),
    ).length,
    pilots: names(
      current.rosterProjection?.pilots,
      saved.rosterProjection?.pilots,
      ({ pilotId }) => pilotId,
      ({ pilotName }) => pilotName,
    ),
    units: names(
      current.rosterProjection?.units,
      saved.rosterProjection?.units,
      ({ unitId }) => unitId,
      ({ unitName }) => unitName,
    ),
    missions: names(
      current.missions,
      saved.missions,
      ([id]) => id,
      ([, { name }]) => name,
    ),
  };
}

/**
 * An applied result lists only the units it was written to, and that list
 * counts as complete. One that left out a unit nobody could identify goes back
 * to the campaign as an incomplete list, so it counts as it did before.
 */
export function withOpenManifests(
  saved: Pick<SerializedCampaignBody, 'battleUnitManifests' | 'currentDate'>,
  outcomes: readonly IAppliedCombatOutcome[],
): {
  readonly outcomes: readonly IAppliedCombatOutcome[];
  readonly manifests: SerializedCampaignBody['battleUnitManifests'];
} {
  const manifests = { ...saved.battleUnitManifests };
  const open = outcomes.map((outcome) => {
    const { unitManifest: units, ...rest } = outcome;
    if (
      !units ||
      outcome.unitDeltas.every(
        ({ side, unitId }) => side !== GameSide.Player || units[unitId],
      )
    )
      return outcome;
    manifests[outcome.matchId] ??= {
      units,
      complete: false,
      recordedOn: saved.currentDate,
    };
    return rest;
  });
  return { outcomes: open, manifests };
}

/** What waits in `saved` once `outcomes` wait again beside its own results. */
function waitingAgain(
  saved: SerializedCampaignBody,
  outcomes: readonly IAppliedCombatOutcome[],
): Pick<
  SerializedCampaignBody,
  'battleUnitManifests' | 'pendingBattleOutcomes'
> {
  const open = withOpenManifests(saved, outcomes);
  const again = new Set(outcomes.map(({ matchId }) => matchId));
  return {
    battleUnitManifests: open.manifests,
    pendingBattleOutcomes: [
      ...open.outcomes,
      ...(saved.pendingBattleOutcomes ?? []).filter(
        ({ matchId }) => !again.has(matchId),
      ),
    ],
  };
}

/**
 * The campaign to go on with: `saved`, with the corrected result and the
 * battles that counted together with it waiting to be applied. The co-op
 * session and the list of corrections are the current ones.
 */
export function campaignBeforeBattle(input: {
  readonly saved: SerializedCampaignBody;
  readonly current: SerializedCampaignBody;
  /** The results that counted with that save, in their order. */
  readonly outcomes: readonly IAppliedCombatOutcome[];
  readonly matchId: string;
  readonly correction: IBattleCorrection;
  readonly reason: string;
  readonly nowIso: string;
}): SerializedCampaignBody {
  const { saved, current, matchId } = input;
  const again = countableAgain(saved, input.outcomes);
  const recorded = again.find((outcome) => outcome.matchId === matchId);
  if (!recorded)
    throw new BattleCorrectionError('The result of this battle is not kept.');
  const corrected = correctedOutcome(recorded, input.correction, saved);
  const counted = again.map((outcome) => outcome.matchId);
  const lost = battleCorrectionLoss(saved, current, counted, matchId);
  const record: IBattleCorrectionRecord = {
    matchId,
    correctedAt: input.nowIso,
    reason: input.reason,
    before: battleResultSummary(recorded),
    after: battleResultSummary(corrected),
    lost,
  };
  const { coopSession: _session, ...body } = saved;
  return {
    ...body,
    ...waitingAgain(
      saved,
      again.map((outcome) =>
        outcome.matchId === matchId ? corrected : outcome,
      ),
    ),
    ...(current.coopSession && { coopSession: current.coopSession }),
    processedBattleIds: [
      ...(saved.processedBattleIds ?? []),
      ...battlesGone(saved, current, counted),
    ],
    battleCorrections: [...(current.battleCorrections ?? []), record],
  };
}

/** What going from `current` back to the backup `saved` takes away. */
export function lossOfBackup(
  saved: SerializedCampaignBody,
  current: SerializedCampaignBody,
): IBattleCorrectionLoss {
  const lost = battleCorrectionLoss(saved, current, [], '');
  return { ...lost, recountedBattleIds: [] };
}

/**
 * The campaign to go on with after going back to the backup `saved`. Battles
 * since then stay closed to a late result. The co-op session and the list of
 * corrections are the current ones.
 */
export function campaignFromBackup({
  saved,
  current,
  nowIso,
}: {
  readonly saved: SerializedCampaignBody;
  readonly current: SerializedCampaignBody;
  readonly nowIso: string;
}): SerializedCampaignBody {
  const { coopSession: _session, ...body } = saved;
  const gone = battlesGone(saved, current, []);
  return {
    ...body,
    battleUnitManifests:
      saved.battleUnitManifests &&
      Object.fromEntries(
        Object.entries(saved.battleUnitManifests).filter(
          ([id]) => !gone.includes(id),
        ),
      ),
    ...(current.coopSession && { coopSession: current.coopSession }),
    processedBattleIds: [...(saved.processedBattleIds ?? []), ...gone],
    battleCorrections: [
      ...(current.battleCorrections ?? []),
      { correctedAt: nowIso, lost: lossOfBackup(saved, current) },
    ],
  };
}

/**
 * The campaign a repair starts from the good save `saved` of the damaged
 * `current`. The results that counted right after the save wait again. It has
 * its own id, keeps the old dice and has no co-op session: a friend's copy of
 * the damaged campaign can never be taken for this one.
 */
export function repairedCampaign({
  saved,
  current,
  outcomes,
  campaignId,
  name,
  nowIso,
}: {
  readonly saved: SerializedCampaignBody;
  readonly current: SerializedCampaignBody;
  readonly outcomes: readonly IAppliedCombatOutcome[];
  readonly campaignId: string;
  /** Of the damaged campaign. */
  readonly name: string;
  readonly nowIso: string;
}): SerializedCampaignBody {
  const again = countableAgain(saved, outcomes);
  const { coopSession: _session, ...body } = campaignFromBackup({
    saved: { ...saved, ...waitingAgain(saved, again) },
    current,
    nowIso,
  });
  const repair: IBackupRestoreRecord = {
    correctedAt: nowIso,
    lost: lossOfRepair(saved, current, outcomes),
    repairOf: { campaignId: saved.id, name },
  };
  const copy: SerializedCampaignBody = {
    ...body,
    name: name.endsWith(REPAIRED) ? name : `${name}${REPAIRED}`,
    rngSeed: resolveCampaignSeed(saved),
    battleCorrections: [...(current.battleCorrections ?? []), repair],
  };
  // The roster, its missions and the battles name the campaign they are of.
  return {
    ...(JSON.parse(JSON.stringify(copy), (key, value: unknown) =>
      key === 'campaignId' && value === saved.id ? campaignId : value,
    ) as SerializedCampaignBody),
    battleCorrections: copy.battleCorrections,
    id: campaignId,
  };
}

const REPAIRED = ' (Repaired)';

/** What a repair from `saved` takes away when `outcomes` wait again. */
export function lossOfRepair(
  saved: SerializedCampaignBody,
  current: SerializedCampaignBody,
  outcomes: readonly IAppliedCombatOutcome[],
): IBattleCorrectionLoss {
  return battleCorrectionLoss(
    saved,
    current,
    outcomes.map(({ matchId }) => matchId),
    '',
  );
}
