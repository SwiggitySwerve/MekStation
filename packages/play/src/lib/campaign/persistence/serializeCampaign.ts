/**
 * Campaign serialization
 *
 * Pure, total `serializeCampaign` / `deserializeCampaignBody` functions.
 * A round-trip (`deserializeCampaignBody(serializeCampaign(c))`)
 * reproduces the original campaign — `Map`s restored as `Map`s, `Date`s restored as
 * `Date`s, `Money` restored as `Money`.
 */

import type { CampaignGoneBack } from '@/types/campaign/BattleCorrection';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { CampaignType } from '@/types/campaign/CampaignType';
import type { TransactionType } from '@/types/campaign/enums/TransactionType';
import type { IDailyBattleAuditEntry } from '@/types/campaign/IDailyBattleAuditEntry';
import type { IFinances } from '@/types/campaign/IFinances';
import type { ILoan } from '@/types/campaign/Loan';
import type {
  SerializedAmortizedLoan,
  SerializedCampaign,
  SerializedCampaignBody,
  SerializedFinances,
  SerializedTransaction,
} from '@/types/campaign/SerializedCampaign';
import type { Transaction } from '@/types/campaign/Transaction';

import { campaignPilotRecordsSchema } from '@/lib/campaign/personnel/campaignPilotRecords';
import { Money } from '@/types/campaign/Money';

import { normalizeShoppingList } from '../acquisition/shoppingList';
import { stampMissingAppliedOn } from '../appliedOutcomes';
import { normalizeMarketOffers } from '../markets/offerLifecycle';
import {
  rehydrateContractMarket,
  rehydrateMissionMap,
} from './missionSerialization';
import { deserializeRosterEntry } from './rosterEntry';
import { unpackWaitingLogs } from './waitingLogs';

// Finances (nested Money + Date)

/**
 * Flatten `IFinances` into a JSON-safe shape — `Money` instances become
 * C-bill scalars and transaction `Date`s become ISO strings.
 */
export function serializeFinances(finances: IFinances): SerializedFinances {
  return {
    transactions: finances.transactions.map(
      (t): SerializedTransaction => ({
        id: t.id,
        type: t.type,
        amount: t.amount.amount,
        date: t.date.toISOString(),
        description: t.description,
        ...(t.notes && { notes: t.notes }),
      }),
    ),
    balance: finances.balance.amount,
    // W3.1 follow-on (T3): flatten the amortization-engine ledger
    // (Money → scalar, Date → ISO) so financialProcessor's loan state
    // survives the server round trip — the same treatment the store path
    // applies. Omitted when the campaign never used the loan system.
    loans: finances.loans?.map(
      (l): SerializedAmortizedLoan => ({
        id: l.id,
        principal: l.principal.amount,
        annualRate: l.annualRate,
        termMonths: l.termMonths,
        monthlyPayment: l.monthlyPayment.amount,
        remainingPrincipal: l.remainingPrincipal.amount,
        startDate: l.startDate.toISOString(),
        nextPaymentDate: l.nextPaymentDate.toISOString(),
        paymentsRemaining: l.paymentsRemaining,
        isDefaulted: l.isDefaulted,
      }),
    ),
  };
}

/**
 * Rebuild `IFinances` from its JSON-safe form — C-bill scalars become
 * `Money` instances and ISO strings become `Date`s.
 */
function deserializeFinances(finances: SerializedFinances): IFinances {
  return {
    transactions: finances.transactions.map(
      (t): Transaction => ({
        id: t.id,
        type: t.type as TransactionType,
        amount: new Money(t.amount),
        date: new Date(t.date),
        description: t.description,
        ...(t.notes && { notes: t.notes }),
      }),
    ),
    balance: new Money(finances.balance),
    // W3.1 follow-on (T3): rehydrate the amortization ledger with live
    // Money / Date instances — financialProcessor.processLoanPayments does
    // Money math and Date comparisons on these. Absent on pre-fix
    // snapshots, in which case the finances simply carry no ledger.
    loans: finances.loans?.map(
      (l): ILoan => ({
        id: l.id,
        principal: new Money(l.principal),
        annualRate: l.annualRate,
        termMonths: l.termMonths,
        monthlyPayment: new Money(l.monthlyPayment),
        remainingPrincipal: new Money(l.remainingPrincipal),
        startDate: new Date(l.startDate),
        nextPaymentDate: new Date(l.nextPaymentDate),
        paymentsRemaining: l.paymentsRemaining,
        isDefaulted: l.isDefaulted,
      }),
    ),
  };
}

// Campaign body

/**
 * Serialize a live `ICampaign` into a JSON-safe `SerializedCampaignBody`:
 * `Map` fields become arrays of `[key, value]` pairs, `Date` fields
 * become ISO strings, and the `finances` sub-tree is flattened.
 *
 * Pure and total — never throws, never mutates the input.
 */
export function serializeCampaign(campaign: ICampaign): SerializedCampaignBody {
  // Command-tier extension fields (loans / markets) live on the campaign
  // behind `ICampaignCommandExtensions` — widen once so the serializer
  // sees them.
  const extended = campaign as ICampaignWithCommand;
  const dailyBattleAudit =
    (
      campaign as ICampaign & {
        dailyBattleAudit?: readonly IDailyBattleAuditEntry[];
      }
    ).dailyBattleAudit ?? undefined;
  return {
    id: campaign.id,
    name: campaign.name,
    currentDate: campaign.currentDate.toISOString(),
    factionId: campaign.factionId,
    forces: Array.from(campaign.forces.entries()),
    rootForceId: campaign.rootForceId,
    missions: Array.from(campaign.missions.entries()),
    finances: serializeFinances(campaign.finances),
    factionStandings: campaign.factionStandings,
    shoppingList: campaign.shoppingList,
    options: campaign.options,
    campaignType: campaign.campaignType,
    activePreset: campaign.activePreset,
    campaignStartDate: campaign.campaignStartDate
      ? campaign.campaignStartDate.toISOString()
      : undefined,
    description: campaign.description,
    iconUrl: campaign.iconUrl,
    createdAt: campaign.createdAt,
    updatedAt: campaign.updatedAt,
    unitCombatStates: campaign.unitCombatStates,
    partsInventory: campaign.partsInventory,
    repairQueue: campaign.repairQueue,
    unitMaxStates: campaign.unitMaxStates,
    salvageAllocations: campaign.salvageAllocations,
    salvageReports: campaign.salvageReports,
    pendingBattleOutcomes: campaign.pendingBattleOutcomes,
    processedBattleIds: campaign.processedBattleIds,
    battleUnitManifests: campaign.battleUnitManifests,
    legacyCombatStateFlags: campaign.legacyCombatStateFlags,
    pendingQuarantineRecords: campaign.pendingQuarantineRecords,
    gmInterventionEvents: campaign.gmInterventionEvents,
    timeCascadeEvents: campaign.timeCascadeEvents,
    owedDayWork: campaign.owedDayWork,
    owedJourney: campaign.owedJourney,
    recentlyAppliedOutcomes: campaign.recentlyAppliedOutcomes,
    dailyBattleAudit,
    // The loan ledger is a campaign-extension field; every `ICampaignLoan`
    // field is already a JSON-safe scalar so it serializes directly. Omitted
    // when absent.
    loans: extended.loans,
    // Audit D-10 (W3.4): the replayability seed travels with the body.
    rngSeed: campaign.rngSeed,
    // W3.1 follow-on (T3): mirror the remaining store-path fields into the
    // server body — combat teams, refit/prestige/morale/starmap state,
    // co-op identity, and the command-tier markets. All JSON-safe shapes;
    // all optional, so they vanish from the wire when absent.
    combatTeams: campaign.combatTeams,
    refitOrders: campaign.refitOrders,
    unitConfigurations: campaign.unitConfigurations,
    unitPrestige: campaign.unitPrestige,
    unitMaintenance: campaign.unitMaintenance,
    rentedBays: campaign.rentedBays,
    battleLossOffers: campaign.battleLossOffers,
    battleCorrections: campaign.battleCorrections,
    moraleState: campaign.moraleState,
    moraleTransitions: campaign.moraleTransitions,
    moraleCountedMatchIds: campaign.moraleCountedMatchIds,
    currentSystemId: campaign.currentSystemId,
    arrivesOn: campaign.arrivesOn,
    prisoners: campaign.prisoners,
    prisonerRansomOffer: campaign.prisonerRansomOffer,
    prisonerCustody: campaign.prisonerCustody,
    capturedPeople: campaign.capturedPeople,
    capturedRansomOffer: campaign.capturedRansomOffer,
    coopSession: campaign.coopSession,
    personnelMarket: extended.personnelMarket,
    contractMarket: extended.contractMarket,
    // Legacy envelope mirror: deserialize safely, but no production UI
    // derives active-contract state from this field.
    activeContract: extended.activeContract,
    unitMarket: extended.unitMarket,
    unitDeliveries: extended.unitDeliveries,
  };
}

/**
 * Rebuild a live `ICampaign` from a `SerializedCampaignBody`: arrays of
 * pairs become `Map`s, ISO strings become `Date`s, and `finances` is
 * rehydrated with `Money` instances.
 *
 * Pure and total — the inverse of `serializeCampaign`.
 */
export function deserializeCampaignBody(
  body: SerializedCampaignBody,
): ICampaign {
  return normalizeMarketOffers({
    id: body.id,
    name: body.name,
    currentDate: new Date(body.currentDate),
    factionId: body.factionId,
    forces: new Map(body.forces),
    rootForceId: body.rootForceId,
    missions: rehydrateMissionMap(body.missions),
    finances: deserializeFinances(body.finances),
    factionStandings: body.factionStandings,
    shoppingList: normalizeShoppingList(
      body.shoppingList,
      body.currentDate,
      body.partsInventory,
    ),
    options: body.options,
    campaignType: body.campaignType as CampaignType,
    activePreset: body.activePreset,
    campaignStartDate: body.campaignStartDate
      ? new Date(body.campaignStartDate)
      : undefined,
    description: body.description,
    iconUrl: body.iconUrl,
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
    unitCombatStates: body.unitCombatStates,
    partsInventory: body.partsInventory ?? [],
    repairQueue: body.repairQueue,
    unitMaxStates: body.unitMaxStates,
    salvageAllocations: body.salvageAllocations,
    salvageReports: body.salvageReports,
    pendingBattleOutcomes: unpackWaitingLogs(body.pendingBattleOutcomes),
    processedBattleIds: body.processedBattleIds,
    battleUnitManifests: body.battleUnitManifests,
    legacyCombatStateFlags: body.legacyCombatStateFlags,
    pendingQuarantineRecords: body.pendingQuarantineRecords,
    gmInterventionEvents: body.gmInterventionEvents,
    timeCascadeEvents: body.timeCascadeEvents,
    owedDayWork: body.owedDayWork,
    owedJourney: body.owedJourney,
    // Old records have no `appliedOn` (their `capturedAt` is a wall-clock
    // instant, not a campaign date): stamp the loaded campaign's date.
    recentlyAppliedOutcomes: stampMissingAppliedOn(
      body.recentlyAppliedOutcomes,
      new Date(body.currentDate),
    ),
    dailyBattleAudit: body.dailyBattleAudit,
    // Restore the loan ledger. Absent on pre-CP2b snapshots,
    // in which case the campaign simply carries no `loans` field.
    ...(body.loans !== undefined ? { loans: body.loans } : {}),
    // Audit D-10 (W3.4): restore the replayability seed. Absent on
    // pre-fix snapshots — daily RNG falls back to an id-derived seed.
    ...(body.rngSeed !== undefined ? { rngSeed: body.rngSeed } : {}),
    // W3.1 follow-on (T3): restore the mirrored store-path fields. All
    // optional — absent on pre-fix snapshots, in which case the campaign
    // simply carries no such field (every consumer already defaults to an
    // empty projection), matching the store path's deserializeCampaign.
    combatTeams: body.combatTeams,
    refitOrders: body.refitOrders,
    unitConfigurations: body.unitConfigurations,
    unitPrestige: body.unitPrestige,
    unitMaintenance: body.unitMaintenance,
    rentedBays: body.rentedBays,
    battleLossOffers: body.battleLossOffers,
    battleCorrections: body.battleCorrections,
    moraleState: body.moraleState,
    moraleTransitions: body.moraleTransitions,
    moraleCountedMatchIds: body.moraleCountedMatchIds,
    currentSystemId: body.currentSystemId,
    arrivesOn: body.arrivesOn,
    prisoners: body.prisoners,
    prisonerRansomOffer: body.prisonerRansomOffer,
    prisonerCustody: body.prisonerCustody,
    capturedPeople: body.capturedPeople,
    capturedRansomOffer: body.capturedRansomOffer,
    coopSession: body.coopSession,
    personnelMarket: body.personnelMarket,
    contractMarket: rehydrateContractMarket(body.contractMarket),
    // Keep legacy snapshots loadable; consumers derive the active contract
    // from `missions` rather than this compatibility projection.
    activeContract: body.activeContract,
    unitMarket: body.unitMarket,
    unitDeliveries: body.unitDeliveries,
  } as ICampaign);
}

const isObject = (value: unknown): boolean =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isIdList = (ids: unknown): boolean =>
  Array.isArray(ids) && ids.every((id) => typeof id === 'string');

/** Both restores and corrections feed the history view and close lost battles. */
function canLoadCorrection(entry: CampaignGoneBack): boolean {
  if (
    typeof entry?.correctedAt !== 'string' ||
    typeof entry.lost?.backTo !== 'string' ||
    typeof entry.lost.from !== 'string' ||
    !isIdList(entry.lost.battleIds) ||
    !isIdList(entry.lost.recountedBattleIds)
  )
    return false;
  if ('matchId' in entry)
    return (
      typeof entry.matchId === 'string' &&
      isObject(entry.before) &&
      isObject(entry.after)
    );
  return (
    entry.repairOf === undefined ||
    (typeof entry.repairOf?.campaignId === 'string' &&
      typeof entry.repairOf.name === 'string')
  );
}

/** The dashboard can receive a cached campaign before the server answers. */
export function canLoadCampaignDashboard(
  input: Pick<SerializedCampaignBody, 'options' | 'battleCorrections'>,
): boolean {
  return (
    isObject(input.options) &&
    (input.battleCorrections === undefined ||
      (Array.isArray(input.battleCorrections) &&
        input.battleCorrections.every(canLoadCorrection)))
  );
}

/** Money defaults a missing amount to zero and rounds to cents. A page must
 * be able to save again without changing a single stored ledger amount. */
function keepsLedgerAmounts(
  saved: SerializedFinances,
  next: SerializedFinances,
): boolean {
  const unchanged = (amount: number, after: number | undefined): boolean =>
    Number.isFinite(amount) && amount === after;
  return (
    unchanged(saved.balance, next.balance) &&
    saved.transactions.every((entry, i) =>
      unchanged(entry.amount, next.transactions[i]?.amount),
    ) &&
    (saved.loans ?? []).every((loan, i) => {
      const after = next.loans?.[i];
      return (
        !!after &&
        unchanged(loan.principal, after.principal) &&
        unchanged(loan.monthlyPayment, after.monthlyPayment) &&
        unchanged(loan.remainingPrincipal, after.remainingPrincipal)
      );
    })
  );
}

/**
 * Exercise the page loader and its next save without replacing the original body.
 * @spec docs/OWNER-DECISIONS.md#shared-history-and-repair
 */
export function canLoadCampaignBody(body: SerializedCampaignBody): boolean {
  try {
    if (
      typeof body.id !== 'string' ||
      !body.id ||
      typeof body.name !== 'string' ||
      typeof body.factionId !== 'string' ||
      typeof body.currentDate !== 'string' ||
      !Number.isFinite(body.finances?.balance) ||
      !isObject(body.factionStandings) ||
      !Array.isArray(body.forces) ||
      !canLoadCampaignDashboard(body)
    )
      return false;
    // Invalid dates can be constructed but fail on the next save.
    const campaign = deserializeCampaignBody(body);
    const next = serializeCampaign(campaign);
    if (!keepsLedgerAmounts(body.finances, next.finances)) return false;
    for (const force of campaign.forces.values()) {
      if (typeof force?.id !== 'string' || !isIdList(force.unitIds))
        return false;
    }
    for (const standing of Object.values(campaign.factionStandings)) {
      if (!Number.isFinite(standing?.regard)) return false;
    }
    // The page restores its roster separately from the campaign itself.
    const roster = body.rosterProjection;
    if (roster === undefined) return true;
    if (
      roster.campaignId !== body.id ||
      !Array.isArray(roster.units) ||
      !Array.isArray(roster.pilots) ||
      !Array.isArray(roster.missions) ||
      roster.units.some((unit) => typeof unit?.unitId !== 'string') ||
      roster.missions.some(
        (mission) => !Array.isArray(mission?.deployedUnitIds),
      )
    )
      return false;
    // Old rosters can predate the lifetime counter. A present counter
    // must be usable by the same credit writer that receives the roster.
    const fields = campaignPilotRecordsSchema.shape.pilots.element.shape;
    for (const pilot of roster.pilots) {
      if (
        !fields.pilotId.safeParse(pilot?.pilotId).success ||
        (pilot.xp !== undefined &&
          !fields.unspent.safeParse(pilot.xp).success) ||
        (pilot.campaignXpEarned !== undefined &&
          !fields.earned.safeParse(pilot.campaignXpEarned).success)
      )
        return false;
      deserializeRosterEntry(pilot);
    }
    return true;
  } catch {
    return false;
  }
}

/** The requested key, envelope and playable body must name the same campaign.
 * The device and save time are required by the durable row writer. */
export function canLoadCampaignRecord(
  record: SerializedCampaign,
  campaignId: string,
): boolean {
  return (
    record.campaignId === campaignId &&
    record.body?.id === campaignId &&
    typeof record.originDeviceId === 'string' &&
    typeof record.savedAt === 'string' &&
    Number.isSafeInteger(record.schemaVersion) &&
    canLoadCampaignBody(record.body)
  );
}
