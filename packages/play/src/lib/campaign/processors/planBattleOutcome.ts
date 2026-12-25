/**
 * The pure post-battle core: what applying one combat outcome does to a
 * campaign, planned from explicit roster, vault, clock and vault-write inputs.
 * It reads no store and commits nothing. The browser wrapper
 * (`applyPostBattle` and the day pipeline in postBattleProcessor.ts) commits
 * the returned patches, records and effects at its D-5 commit point; the solo
 * server calls this directly.
 *
 * A failing outcome throws before anything is planned for commit (T3), so a
 * caller that catches keeps the outcome queued with zero side effects.
 */

import type { AutoAwardTrigger } from '@/types/campaign/awards/autoAwardTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnappliedDeltaQuarantineRecord } from '@/types/campaign/LegacyCombatStateMigration';
import type { IUnitPrestige } from '@/types/campaign/Prestige';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import type { IPilotBattleRecord } from '@/types/pilot';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { battleResultForSide } from '@/types/gameplay/BattleResult';
import { plural } from '@/utils/formatting/plural';

import type { IDayEvent } from '../dayPipeline';
import type { ISkippedNonFiniteUnitLocation } from './postBattleProcessor.helpers';

import { withAppliedOn, withoutStoredLog } from '../appliedOutcomes';
import { withoutUsedBombs } from '../battle/bombStores';
import { planOutcomeUnitWrites } from '../battleUnitManifest';
import { offerBattleLosses } from '../contracts/battleLossCompensation';
import { offerFollowUp } from '../contracts/followUpContract';
import { enemyKeepsField } from '../contracts/interception';
import { personnelNews } from '../dayPipeline';
import {
  applyContractStanding,
  standingChangeEvents,
} from '../factionStanding/contractStanding';
import { fatigueActions } from '../fatigue/fatigue';
import { applyOutcomePrestige } from '../prestige/applyOutcomePrestige';
import { captureOwnPeople } from '../prisoners/captives';
import { capturePrisoners } from '../prisoners/capture';
import { unappliedDeltaEffects } from '../unappliedDeltaEffects';
import { applyContractClosure } from './contractClosure';
import { applyOutcomeDeltas } from './postBattleProcessor.deltas';
import { applyContractDelta, playerWon } from './postBattleProcessor.helpers';
import { withDriversRolled } from './vehicleCrewFate';

export interface IPostBattleCampaignExtensions {
  readonly pendingBattleOutcomes?: readonly ICombatOutcome[];
  readonly processedBattleIds?: readonly string[];
  readonly pendingFulfilledContractIds?: readonly string[];
  readonly processedFulfilledContractIds?: readonly string[];
}

export type ICampaignWithBattleState = ICampaign &
  IPostBattleCampaignExtensions;

export interface IPostBattleApplied {
  readonly matchId: string;
  readonly pilotsUpdated: readonly string[];
  readonly unitsUpdated: readonly string[];
  readonly contractUpdated: string | null;
  readonly skippedDuplicate: boolean;
  /**
   * Delta locations not written because their value was not a finite
   * number (an engine-side gap; see `applyUnitDelta`). Empty when clean.
   */
  readonly skippedNonFiniteLocations: readonly ISkippedNonFiniteUnitLocation[];
}

export interface IPlanBattleOutcomeInput {
  readonly campaign: ICampaignWithBattleState;
  readonly outcome: ICombatOutcome;
  /** The campaign's roster entries, which the pilot patches are computed from. */
  readonly roster: readonly ICampaignRosterEntry[];
  /** The campaign's units, which name each crew. */
  readonly units?: readonly IRosterUnitProjection[];
  /** The vault pilots; a roster pilot without one earns no career record. */
  readonly pilots: readonly IPilot[];
  /**
   * The apply instant: campaign and settled-contract `updatedAt`, unit
   * `lastUpdated`, prestige, closure, publish. The plan reads no wall clock.
   */
  readonly nowIso: string;
  /** False on a co-op guest mirror: no career records and no award grant. */
  readonly writesVault: boolean;
}

/** Commit-time effects the caller performs after committing the plan. */
export interface IBattleOutcomeEffects {
  /** Write to the device-local quarantine store (R3); already pending on the campaign. */
  readonly quarantineRecords: readonly IUnappliedDeltaQuarantineRecord[];
  /**
   * Grant the auto-awards this battle can move, evaluated on the committed
   * roster and vault for `pilotIds`; null when the vault is not written.
   */
  readonly awards: {
    readonly trigger: Extract<
      AutoAwardTrigger,
      'post_scenario' | 'post_mission'
    >;
    readonly pilotIds: readonly string[];
  } | null;
}

export interface IBattleOutcomePlan {
  readonly campaign: ICampaignWithBattleState;
  readonly summary: IPostBattleApplied;
  /** The battle's day events, before any award events the commit adds. */
  readonly events: IDayEvent[];
  /** Roster entry patches keyed by pilot id, for `applyPilotPatches`. */
  readonly pilotPatches: ReadonlyMap<string, Partial<ICampaignRosterEntry>>;
  /** One career record per vault pilot this battle recorded, keyed by pilot id. */
  readonly battleRecords: ReadonlyMap<string, IPilotBattleRecord>;
  readonly effects: IBattleOutcomeEffects;
}

/** The apply-once guard: this match's outcome is already in the campaign. */
export function isBattleOutcomeApplied(
  campaign: Pick<ICampaignWithBattleState, 'processedBattleIds'>,
  matchId: string,
): boolean {
  return (campaign.processedBattleIds ?? []).includes(matchId);
}

const NO_EFFECTS: IBattleOutcomeEffects = {
  quarantineRecords: [],
  awards: null,
};

export function planBattleOutcome({
  campaign,
  outcome: fought,
  roster,
  units,
  pilots,
  nowIso,
  writesVault,
}: IPlanBattleOutcomeInput): IBattleOutcomePlan {
  const outcome = withDriversRolled(campaign, fought);
  if (isBattleOutcomeApplied(campaign, outcome.matchId)) {
    return {
      campaign,
      summary: {
        matchId: outcome.matchId,
        pilotsUpdated: [],
        unitsUpdated: [],
        contractUpdated: null,
        skippedDuplicate: true,
        skippedNonFiniteLocations: [],
      },
      events: [],
      pilotPatches: new Map(),
      battleRecords: new Map(),
      effects: NO_EFFECTS,
    };
  }
  if (outcome.unreadableLog !== undefined)
    throw new Error(
      "The event log of this battle could not be read from this browser's storage, so the result was not counted. It still waits here.",
    );
  const processed = campaign.processedBattleIds ?? [];
  const missions = new Map(campaign.missions);
  const unitStates: Record<string, IUnitCombatState> = {
    ...(campaign.unitCombatStates ?? {}),
  };
  // Who can recover wrecks and take prisoners afterwards.
  const holdsField =
    playerWon(outcome) &&
    !enemyKeepsField(
      outcome.contractId ? missions.get(outcome.contractId) : undefined,
      outcome,
    );
  // T1: which roster unit each player delta is written under. A delta the
  // launch manifest does not name is written to no unit and flagged.
  const plan = planOutcomeUnitWrites(campaign, outcome);
  const unapplied = unappliedDeltaEffects(campaign, outcome.matchId, plan);

  const {
    crewDeltas,
    pilotPatches: battlePatches,
    battleRecords,
    pilotsUpdated,
    unitsUpdated,
    errors,
    skippedNonFiniteLocations,
  } = applyOutcomeDeltas({
    campaign,
    outcome,
    plan,
    wonByPlayer: holdsField,
    unitStates,
    nowIso,
    writesVault,
    roster,
    units,
    pilots,
  });
  // T3: a per-unit failure fails the whole outcome, before anything is
  // returned for commit; the caller keeps it queued and out of
  // `processedBattleIds`.
  if (errors.length > 0) {
    throw new Error(errors.join('; '));
  }
  const found = captureOwnPeople(
    campaign,
    outcome,
    // As the battle left them: a strained old injury can have killed someone.
    roster.map((entry) => ({ ...entry, ...battlePatches.get(entry.pilotId) })),
    crewDeltas,
  );
  // Whoever was gone before this battle was applied is not there to be taken.
  const wasThere = ({ pilotId }: { readonly pilotId: string }) =>
    battlePatches.has(pilotId);
  const captured = {
    held: found.held.filter(wasThere),
    lost: found.lost.filter(wasThere),
  };
  const pilotPatches = new Map(battlePatches);
  for (const { pilotId } of captured.held) {
    pilotPatches.set(pilotId, {
      ...pilotPatches.get(pilotId),
      status: CampaignPilotStatus.MIA,
    });
  }
  for (const { pilotId, patch } of captured.lost) {
    pilotPatches.set(pilotId, { ...pilotPatches.get(pilotId), ...patch });
  }
  // Their own sentence says what became of them.
  const lostIds = new Set(captured.lost.map(({ pilotId }) => pilotId));
  // D-5: every step that can throw (contract delta, prestige) runs before
  // the caller's commit point, so a partial failure leaves zero side effects
  // and the queued outcome can be re-applied safely.
  const battleRecordPilotIds = [...battleRecords.keys()];
  const contractDelta = applyContractDelta(campaign, missions, outcome, nowIso);
  const updatedContract = contractDelta?.contract ?? null;
  const remainingQueue = (campaign.pendingBattleOutcomes ?? []).filter(
    (o) => o.matchId !== outcome.matchId,
  );
  // `appliedOn` is the campaign's own time for this outcome (the in-game
  // date it is applied on). `capturedAt` is a wall-clock instant and is not
  // a campaign date, so nothing downstream compares it with one.
  // T1: the manifest moves onto the applied record, so later readers of
  // `recentlyAppliedOutcomes` (repair queue) map deltas the same way.
  const appliedRecord: IAppliedCombatOutcome = withAppliedOn(
    withoutStoredLog({ ...outcome, unitManifest: plan.appliedManifest }),
    campaign.currentDate,
  );
  const recentlyApplied: readonly IAppliedCombatOutcome[] = [
    ...(campaign.recentlyAppliedOutcomes ?? []),
    appliedRecord,
  ];
  const { [outcome.matchId]: _appliedManifest, ...pendingManifests } =
    campaign.battleUnitManifests ?? {};
  const pendingFulfilled = campaign.pendingFulfilledContractIds ?? [];
  const processedFulfilled = campaign.processedFulfilledContractIds ?? [];
  const terminalContract = contractDelta?.flippedToTerminal
    ? contractDelta.contract
    : null;
  // The prestige-update
  // step runs when a battle outcome is applied, so per-unit prestige
  // tracks combat results deterministically. The matchId de-dup (above)
  // guarantees this never double-applies.
  const updatedPrestige: readonly IUnitPrestige[] = applyOutcomePrestige(
    outcome,
    campaign.unitPrestige ?? [],
    nowIso,
    plan.appliedManifest,
  );
  const partsInventory = withoutUsedBombs(
    campaign.partsInventory,
    outcome.unitDeltas,
  );
  const contractClosure = terminalContract
    ? applyContractClosure(campaign, terminalContract, nowIso)
    : null;
  const updatedCampaign: ICampaignWithBattleState & {
    readonly recentlyAppliedOutcomes: readonly IAppliedCombatOutcome[];
    readonly pendingFulfilledContractIds: readonly string[];
    readonly processedFulfilledContractIds: readonly string[];
  } = {
    ...campaign,
    missions,
    factionStandings: terminalContract
      ? applyContractStanding(campaign, terminalContract, campaign.currentDate)
          .factionStandings
      : campaign.factionStandings,
    finances: contractClosure
      ? {
          ...campaign.finances,
          balance: contractClosure.balance,
          transactions: contractClosure.transactions,
        }
      : campaign.finances,
    pendingBattleOutcomes: remainingQueue,
    processedBattleIds: [...processed, outcome.matchId],
    unitCombatStates: unitStates,
    ...(partsInventory && { partsInventory }),
    unitPrestige: updatedPrestige,
    recentlyAppliedOutcomes: recentlyApplied,
    ...unapplied.campaignFields,
    ...capturePrisoners(campaign, outcome, holdsField),
    ...(captured.held.length && {
      capturedPeople: [...(campaign.capturedPeople ?? []), ...captured.held],
    }),
    ...(campaign.battleUnitManifests === undefined
      ? {}
      : { battleUnitManifests: pendingManifests }),
    pendingFulfilledContractIds: pendingFulfilled,
    processedFulfilledContractIds: terminalContract
      ? [...processedFulfilled, terminalContract.id]
      : processedFulfilled,
    updatedAt: nowIso,
  };
  // Only the host records offers; a co-op guest mirror (no vault writes) does not.
  const losses = writesVault
    ? offerBattleLosses({
        before: campaign,
        after: updatedCampaign,
        outcome,
        plan,
      })
    : { campaign: updatedCampaign, events: [] };
  const followUp =
    writesVault && terminalContract
      ? offerFollowUp(losses.campaign, terminalContract)
      : { campaign: losses.campaign, events: [] };
  const mission = missions.get(outcome.contractId ?? '');
  const events: IDayEvent[] = [
    {
      type: 'post_battle_applied',
      description: [
        'Battle recorded',
        mission && ` for "${mission.name}"`,
        `: ${battleResultForSide(outcome.report.winner)}, ${plural(pilotsUpdated.length, 'pilot')}, ${plural(unitsUpdated.length, 'unit')}`,
      ]
        .filter(Boolean)
        .join(''),
      severity: 'info',
      data: {
        matchId: outcome.matchId,
        contractId: outcome.contractId,
        pilotsUpdated,
        unitsUpdated,
        contractUpdated: updatedContract?.id ?? null,
        skippedNonFiniteLocations,
        // Saved once the day stands (persistDayAwardGrants).
        battleRecordPilotIds,
      },
    },
  ];
  const taken =
    (updatedCampaign.prisoners?.length ?? 0) -
    (campaign.prisoners?.length ?? 0);
  if (taken > 0) {
    events.push({
      type: 'prisoners_taken',
      description: `${plural(taken, 'enemy pilot')} taken prisoner`,
      severity: 'info',
      data: { matchId: outcome.matchId, taken },
    });
  }
  if (captured.held.length) {
    events.push({
      type: 'people_captured',
      description: `${captured.held.length} of your people taken prisoner. Winning the contract frees them; the enemy may also ask a ransom.`,
      severity: 'warning',
      data: {
        matchId: outcome.matchId,
        pilotIds: captured.held.map(({ pilotId }) => pilotId),
      },
    });
  }
  events.push(
    ...captured.lost.map(({ pilotId, news }) =>
      personnelNews(pilotId, news, { matchId: outcome.matchId }),
    ),
  );
  if (contractDelta?.flippedToTerminal) {
    events.push({
      type: 'contract_fulfilled',
      description: `Contract "${contractDelta.contract.name}" fulfilled (${contractDelta.contract.status})`,
      severity: 'info',
      data: {
        contractId: contractDelta.contract.id,
        newStatus: contractDelta.contract.status,
        previousStatus: contractDelta.previousStatus,
        matchId: outcome.matchId,
      },
    });
    events.push({
      type: 'contract_payment',
      description: contractClosure!.event.description,
      severity: contractClosure!.event.severity,
      data: contractClosure!.event.data,
    });
    events.push(
      ...standingChangeEvents(
        campaign,
        updatedCampaign,
        contractDelta.contract.id,
      ),
    );
  }
  events.push(...followUp.events, ...losses.events);
  for (const entry of roster) {
    const patch = pilotPatches.get(entry.pilotId);
    const killed =
      patch?.status === CampaignPilotStatus.KIA &&
      entry.status !== CampaignPilotStatus.KIA;
    if (lostIds.has(entry.pilotId)) continue;
    if (!killed && !((patch?.wounds ?? 0) > entry.wounds)) continue;
    events.push(
      personnelNews(
        entry.pilotId,
        killed
          ? `${entry.pilotName} was killed in battle`
          : `${entry.pilotName} was wounded in battle (${patch?.wounds}/6)`,
        { matchId: outcome.matchId },
      ),
    );
  }
  // `Fatigue.java:189-259` (e7adc2c) reports after every gain, and may send
  // them on leave, for people still alive.
  for (const entry of roster) {
    const patch = pilotPatches.get(entry.pilotId);
    if (patch?.fatigue === undefined) continue;
    if (patch.status === CampaignPilotStatus.KIA || lostIds.has(entry.pilotId))
      continue;
    const gained = { ...entry, ...patch };
    const after = fatigueActions(
      gained,
      pilots.find((pilot) => pilot.id === entry.pilotId) ?? null,
      losses.campaign,
    );
    if (after.entry !== gained) {
      const { status, recoveringFromFatigue } = after.entry;
      pilotPatches.set(entry.pilotId, {
        ...patch,
        status,
        recoveringFromFatigue,
      });
    }
    events.push(
      ...after.news.map((text) =>
        personnelNews(entry.pilotId, text, { matchId: outcome.matchId }),
      ),
    );
  }
  return {
    campaign: followUp.campaign,
    summary: {
      matchId: outcome.matchId,
      pilotsUpdated,
      unitsUpdated,
      contractUpdated: updatedContract?.id ?? null,
      skippedDuplicate: false,
      skippedNonFiniteLocations,
    },
    events,
    pilotPatches,
    battleRecords,
    effects: {
      quarantineRecords: unapplied.records,
      // A co-op guest grants nothing; its pilots earn through the host's
      // apply (P4(a)). Only the roster pilots who fought are evaluated.
      awards: writesVault
        ? {
            trigger: outcome.scenarioId ? 'post_scenario' : 'post_mission',
            pilotIds: pilotsUpdated,
          }
        : null,
    },
  };
}
