/**
 * What happens during the days a Solo order takes besides rest and pay:
 * turnover, maintenance checks and calendar events, and with `soloDayCare` a
 * hired doctor's work and the day of captured people on either side. A quote
 * names them without rolling. Accepting it runs them day by day with the steps
 * any campaign day runs, in the day's order.
 */
import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterEntry,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';
import type { IPilot } from '@/types/pilot';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { fatigueAfterDays } from '@/lib/campaign/fatigue/fatigue';
import { createMaintenanceProcessor } from '@/lib/campaign/maintenance/maintenanceProcessor';
import { campaignWithArrivals } from '@/lib/campaign/markets/unitDelivery';
import { workingDoctors } from '@/lib/campaign/medical/doctorCapacity';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import {
  deserializeRosterEntry,
  serializeRosterEntry,
} from '@/lib/campaign/persistence/rosterEntry';
import { isRosterPilotRecovering } from '@/lib/campaign/personnel/statusRules';
import { settleCrews } from '@/lib/campaign/personnel/vehicleCrew';
import {
  isContractOver,
  openCaptiveOffer,
  processCaptiveDay,
} from '@/lib/campaign/prisoners/captives';
import { createHealingProcessor } from '@/lib/campaign/processors/healingProcessor';
import {
  processCalendarEvents,
  processHeldPeople,
} from '@/lib/campaign/processors/randomEventsProcessor';
import {
  createTurnoverProcessor,
  shouldRunTurnover,
} from '@/lib/campaign/processors/turnoverProcessor';
import {
  restDaysNeeded,
  restPilot,
} from '@/lib/campaign/recovery/soloPilotRecovery';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { formatCBills } from '@/types/campaign/Money';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { isUnitCombatReady } from '@/types/campaign/UnitCombatState';
import { plural } from '@/utils/formatting/plural';

/** The saved roster once those who left a vehicle's crew are out of it. */
function withSettledCrews(
  roster: SerializedCampaignRosterState,
): SerializedCampaignRosterState {
  const { units, pilots } = settleCrews(roster);
  return { ...roster, units: [...units], pilots: [...pilots] };
}

/**
 * Day processor stores held in memory. Roster patches change the entries the
 * next step reads; the steps a Solo day runs never write the vault.
 */
export function soloDayStores(
  entries: readonly ICampaignRosterEntry[],
  vault: ReadonlyMap<string, IPilot>,
  units: SerializedCampaignRosterState['units'] = [],
): ICampaignDayStores {
  let pilots = entries;
  const applyPilotPatches = (
    patches: ReadonlyMap<string, Partial<ICampaignRosterEntry>>,
  ) => {
    pilots = pilots.map((entry) => {
      const patch = patches.get(entry.pilotId);
      return patch ? { ...entry, ...patch } : entry;
    });
  };
  return {
    roster: {
      getState: () => ({ units, pilots, applyPilotPatches }),
    },
    vault: {
      getState: () => ({
        pilots: [...vault.values()],
        vaultLoaded: true,
        loadPilots: notWritten,
        savePilotAwards: notWritten,
      }),
      setState: notWritten,
    },
    markUnsavedPilotAwards: notWritten,
    quarantineUnappliedDeltas: notWritten,
  };
}

function notWritten(): never {
  throw new Error('A Solo day must not write to the vault');
}

const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * The days on which a unit comes due. Only the maintenance clock is carried
 * from day to day, so no result of a check can change the dates.
 */
function maintenanceDates(
  campaign: ICampaign,
  dates: readonly Date[],
): readonly Date[] {
  const step = createMaintenanceProcessor(soloDayStores([], new Map()));
  let company = campaign;
  return dates.filter((date) => {
    company = step.process(
      campaignWithArrivals({ ...company, currentDate: date }),
      date,
    ).campaign;
    const { unitMaintenance } = company;
    const today = day(date);
    return Object.values(unitMaintenance ?? {}).some(
      ({ lastCheck }) => lastCheck?.date === today,
    );
  });
}

/** A roster entry after the days' rest. The order treats its own pilot. */
function restedEntry(
  entry: SerializedCampaignRosterState['pilots'][number],
  campaign: ICampaign,
  days: number,
  orderedPilotId?: string,
) {
  return entry.pilotId === orderedPilotId
    ? entry
    : restPilot(entry, campaign, days);
}

/** The doctors fit to treat somebody other than the patient in the clinic. */
function doctorsAtWork(
  entries: readonly ICampaignRosterEntry[],
  clinicPatient?: string,
): readonly ICampaignRosterEntry[] {
  const others = entries.filter((entry) => entry.pilotId !== clinicPatient);
  return others.some(isRosterPilotRecovering) ? workingDoctors(others) : [];
}

/** Under Alternate Medical every injury heals by the day's rolls alone, with a
 * doctor or, on Mondays, without one (`medical/alternateMedical.ts`). */
const healsByRolls = ({ options }: ICampaign): boolean =>
  options.medicalSystem === MedicalSystem.ALTERNATE;

/** Whether there is an injury to roll for; wounds without one only rest. */
const hasOpenInjury = ({
  injuries,
}: Pick<ICampaignRosterEntry, 'injuries'>): boolean =>
  injuries?.some(({ permanent }) => !permanent) ?? false;

/** What a preview needs to know about the order's pilot. */
interface IOrderedPilot {
  readonly kind?: string;
  readonly pilot?: { readonly pilotId: string };
}

const clinicPatientOf = ({ kind, pilot }: IOrderedPilot) =>
  kind === 'care' ? pilot?.pilotId : undefined;

/** The doctor's work and the homecomings, named before anything is rolled. */
function previewDayCare(
  campaign: ICampaign,
  roster: SerializedCampaignRosterState,
  dates: readonly Date[],
  ordered: IOrderedPilot,
): string[] {
  if (!campaign.options.soloDayCare) return [];
  const lines: string[] = [];
  const doctors = new Set<string>();
  dates.forEach((_date, index) => {
    const entries = roster.pilots.map((entry) =>
      deserializeRosterEntry(
        restedEntry(entry, campaign, index, ordered.pilot?.pilotId),
      ),
    );
    for (const doctor of doctorsAtWork(entries, clinicPatientOf(ordered)))
      doctors.add(doctor.pilotName);
  });
  if (doctors.size && healsByRolls(campaign))
    lines.push(
      `${[...doctors].join(', ')} ${doctors.size === 1 ? 'treats' : 'treat'} the wounded on these days.`,
    );
  else if (doctors.size)
    lines.push(
      `${[...doctors].join(', ')} ${doctors.size === 1 ? 'treats' : 'treat'} the wounded on these days. A doctor's checks are rolled when you accept and may shorten or lengthen the recovery quoted here.`,
    );
  const wounded = roster.pilots.filter(isRosterPilotRecovering);
  const named = (isChecked: boolean): string =>
    wounded
      .filter(
        (entry) => hasOpenInjury(deserializeRosterEntry(entry)) === isChecked,
      )
      .map((entry) => entry.pilotName)
      .join(', ');
  if (healsByRolls(campaign) && named(false))
    lines.push(`${named(false)}: wounds heal with rest, without a check.`);
  if (healsByRolls(campaign) && named(true))
    lines.push(
      `${named(true)}: injuries heal by checks under Alternate Medical, every day with a doctor and on Mondays without one. They are rolled when you accept. An injury can take longer, become permanent or bring a deadly complication.`,
    );
  // Who comes home depends on how the contract ended, not on a roll.
  const { freed } = processCaptiveDay(
    campaign,
    dates[0]!,
    roster.pilots.map(deserializeRosterEntry),
  );
  if (freed.length)
    lines.push(
      `${freed.length} of your people ${freed.length === 1 ? 'comes' : 'come'} home from captivity on ${day(dates[0]!)}.`,
    );
  const prisonersNews = previewPrisoners(campaign, dates);
  return prisonersNews ? [...lines, prisonersNews] : lines;
}

/** The first of these days that starts a month, when open offers lapse. */
const monthStart = (dates: readonly Date[]): string | undefined =>
  dates.map(day).find((date) => date.endsWith('-01'));

/** What the days can bring for prisoners, and when open offers lapse. */
function previewPrisoners(
  campaign: ICampaign,
  dates: readonly Date[],
): string | undefined {
  const { prisoners, prisonerCustody, capturedPeople } = campaign;
  const first = monthStart(dates);
  const offers = [campaign.prisonerRansomOffer, openCaptiveOffer(campaign)];
  const lapses =
    first !== undefined &&
    offers.some((offer) => offer && offer.offeredOn < first);
  // The enemy asks for our people only while their contract runs.
  const mayAsk =
    first !== undefined &&
    capturedPeople?.some((one) => !isContractOver(campaign, one));
  if (!prisoners?.length && !prisonerCustody?.fallen && !lapses && !mayAsk)
    return undefined;
  return (
    'What these days bring for captured people is decided when you accept.' +
    (lapses ? ` The open ransom offer lapses on ${first}.` : '')
  );
}

/** What will be rolled or happen over the next `days` days, without doing it. */
export function previewSoloDayChecks(
  campaign: ICampaign,
  roster: SerializedCampaignRosterState,
  ordered: IOrderedPilot & { readonly days: number },
): ISoloRecoveryQuote['checks'] {
  const { options } = campaign;
  const { days } = ordered;
  const orderedPilotId = ordered.pilot?.pilotId;
  if (!options.soloDayChecks) return undefined;
  const dates = Array.from({ length: days }, (_, index) =>
    addCampaignDays(campaign.currentDate, index),
  );
  const lines = previewDayCare(campaign, roster, dates, ordered);
  const due = maintenanceDates(campaign, dates);
  if (due.length)
    lines.push(
      due.length > 4
        ? `Maintenance checks on ${due.length} days from ${day(due[0]!)} to ${day(due.at(-1)!)}.`
        : `Maintenance checks on ${due.map(day).join(', ')}.`,
    );
  // Someone who recovers during the order is checked from that day on.
  const turnover = dates.filter(
    (date, index) =>
      shouldRunTurnover(options, date) &&
      roster.pilots.some(
        (entry) =>
          restedEntry(entry, campaign, index + 1, orderedPilotId).status ===
            CampaignPilotStatus.Active ||
          (healsByRolls(campaign) && isRosterPilotRecovering(entry)),
      ),
  );
  if (turnover.length)
    lines.push(`Turnover checks on ${turnover.map(day).join(', ')}.`);
  let seizure = false;
  if (options.useRandomEvents !== false)
    for (const date of dates) {
      const { events } = processCalendarEvents(campaign, date);
      if (!events.length) continue;
      lines.push(`Calendar events on ${day(date)}.`);
      seizure ||= events.some((event) =>
        event.effects.some((effect) => effect.type === 'financial'),
      );
    }
  if (!lines.length) return undefined;
  return { lines, balanceMayChange: turnover.length > 0 || seizure };
}

/**
 * An offer that arrived during this order, whose player has not seen it yet:
 * the enemy repeats it on the first of a month instead of letting it lapse.
 */
function withUnseenOffers(
  campaign: ICampaign,
  orderedOn: Date,
  date: Date,
): ICampaign {
  const today = day(date);
  const repeated = <T extends { readonly offeredOn: string }>(offer?: T) =>
    offer && today.endsWith('-01') && offer.offeredOn >= day(orderedOn)
      ? { ...offer, offeredOn: today }
      : offer;
  const { prisonerRansomOffer, capturedRansomOffer } = campaign;
  return prisonerRansomOffer || capturedRansomOffer
    ? {
        ...campaign,
        prisonerRansomOffer: repeated(prisonerRansomOffer),
        capturedRansomOffer: repeated(capturedRansomOffer),
      }
    : campaign;
}

interface ISoloDayOutcome {
  /** The finances and loans once the days and their checks are paid. */
  readonly company: ICampaign;
  readonly notes: readonly string[];
  readonly changes: Pick<
    SerializedCampaignBody,
    | 'unitCombatStates'
    | 'unitMaintenance'
    | 'repairQueue'
    | 'rosterProjection'
    | 'capturedPeople'
    | 'capturedRansomOffer'
    | 'prisoners'
    | 'prisonerRansomOffer'
    | 'prisonerCustody'
  >;
}

/**
 * Run the days' checks for an accepted order. `after` is the campaign with the
 * order's result and the days' rest; `payDay` charges one day's pay and
 * upkeep, so whoever left that day or earlier is no longer paid. The unit under order that was not ready for battle is in the workshop, so it is
 * not checked. A unit that was ready is checked, and damage from a bad check
 * lands on top of the order's result.
 */
export function runSoloDayChecks({
  campaign,
  roster,
  vault,
  ordered,
  after,
  payDay,
}: {
  readonly campaign: ICampaign;
  readonly roster: SerializedCampaignRosterState;
  readonly vault: ReadonlyMap<string, IPilot>;
  readonly ordered: {
    readonly kind?: string;
    readonly unitId?: string;
    readonly days: number;
    readonly pilot?: SerializedCampaignRosterState['pilots'][number];
  };
  readonly after: SerializedCampaignBody;
  readonly payDay: (today: ICampaign, stores: ICampaignDayStores) => ICampaign;
}): ISoloDayOutcome {
  const { unitId } = ordered;
  const before = unitId ? campaign.unitCombatStates[unitId] : undefined;
  const inShop = before && !isUnitCombatReady(before) ? unitId : undefined;
  const states = { ...after.unitCombatStates };
  if (inShop) states[inShop] = before!;
  let current: ICampaign = {
    ...campaign,
    unitCombatStates: states,
    repairQueue: after.repairQueue,
  };
  const notes: string[] = [];
  // Who eats from the field kitchens, and each character's own skills.
  const company = {
    units: roster.units,
    pilots: roster.pilots,
    vaultPilot: (id: string) => vault.get(id) ?? null,
  };
  const unitName = new Map(
    [
      ...roster.units,
      ...((campaign as ICampaignWithCommand).unitDeliveries ?? []),
    ].map((unit) => [unit.unitId, unit.unitName]),
  );
  const orderedPilotId = ordered.pilot?.pilotId;
  const clinicPatient = clinicPatientOf(ordered);
  // Practice and training are paid for before the days; the clinic's result
  // stands at their end, so its patient starts as they are.
  const stores = soloDayStores(
    roster.pilots.map((entry) =>
      deserializeRosterEntry(
        entry.pilotId === orderedPilotId && entry.pilotId !== clinicPatient
          ? ordered.pilot!
          : entry,
      ),
    ),
    vault,
    roster.units,
  );
  const { getState } = stores.roster;
  // The clinic's patient takes no doctor's bed.
  const outsideClinic: ICampaignDayStores = {
    ...stores,
    roster: {
      getState: () => ({
        ...getState(),
        pilots: getState().pilots.filter(
          (entry) => entry.pilotId !== clinicPatient,
        ),
      }),
    },
  };
  const initial = getState().pilots;
  const treating = new Set<string>();

  for (let index = 0; index < ordered.days; index++) {
    const date = addCampaignDays(campaign.currentDate, index);
    const today = campaignWithArrivals({ ...current, currentDate: date });

    // The order of the day pipeline: healing and rest, fatigue, turnover,
    // maintenance, pay, events.
    const doctors = campaign.options.soloDayCare
      ? doctorsAtWork(getState().pilots, clinicPatient)
      : [];
    const isCareDay =
      doctors.length > 0 ||
      (campaign.options.soloDayCare === true && healsByRolls(campaign));
    if (isCareDay) {
      for (const doctor of doctors) treating.add(doctor.pilotName);
      const healing = createHealingProcessor(outsideClinic).process(
        today,
        date,
      );
      for (const event of healing.events)
        notes.push(`${day(date)}: ${event.description}.`.replace(/\.\.$/, '.'));
    }
    getState().applyPilotPatches(
      new Map(
        getState().pilots.map((entry) => {
          const saved = serializeRosterEntry(entry);
          const rested =
            isCareDay || entry.pilotId === clinicPatient
              ? saved
              : restPilot(saved, today, 1);
          const next = fatigueAfterDays(rested, today, 1, company);
          return [
            entry.pilotId,
            next === saved ? entry : deserializeRosterEntry(next),
          ];
        }),
      ),
    );

    const turnover = createTurnoverProcessor(stores).process(today, date);
    for (const event of turnover.events) {
      const payout = Number(event.data?.payout ?? 0);
      notes.push(
        `${day(date)}: ${event.description}.` +
          (payout > 0 ? ` Paid ${formatCBills(payout)} on leaving.` : ''),
      );
    }
    const maintenance = createMaintenanceProcessor(stores).process(
      turnover.campaign,
      date,
    );
    for (const event of maintenance.events) {
      const id = String(event.data?.unitId);
      notes.push(
        `${day(date)}: ${event.description.replaceAll(id, unitName.get(id) ?? id)}`,
      );
    }
    current = payDay(maintenance.campaign, stores);
    if (campaign.options.soloDayCare) {
      const held = processHeldPeople(
        withUnseenOffers(current, campaign.currentDate, date),
        date,
        outsideClinic,
      );
      current = held.campaign;
      for (const entry of getState().pilots)
        if (held.freed.includes(entry.pilotId))
          notes.push(
            `${day(date)}: ${entry.pilotName} came home from captivity.`,
          );
      for (const { type, description } of held.events)
        if (type !== 'people_freed') notes.push(`${day(date)}: ${description}`);
    }
    if (campaign.options.useRandomEvents !== false) {
      const calendar = processCalendarEvents(current, date);
      current = calendar.campaign;
      for (const event of calendar.events)
        notes.push(`${day(date)}: ${event.title}: ${event.description}`);
    }
  }

  if (treating.size)
    notes.unshift(`${[...treating].join(', ')} treated the wounded.`);
  const pilots = getState().pilots.map((entry, index) => {
    const before = initial[index]!;
    const rested = after.rosterProjection!.pilots[index]!;
    if (entry.pilotId === clinicPatient)
      return entry.departureReason === before.departureReason
        ? rested
        : {
            ...rested,
            status: entry.status,
            departureReason: entry.departureReason,
          };
    if (entry === before) return rested;
    const earned = (entry.xp ?? 0) - (before.xp ?? 0);
    if (earned > 0)
      notes.push(
        `${entry.pilotName} earned ${earned} XP treating the wounded.`,
      );
    // Somebody a doctor left hurt: say how long they have now.
    if (isRosterPilotRecovering(entry) && healsByRolls(campaign))
      notes.push(
        `${entry.pilotName} is still hurt: at least ${plural(entry.recoveryTime, hasOpenInjury(entry) ? 'more check' : 'more day')}.`,
      );
    else if (treating.size && isRosterPilotRecovering(entry))
      notes.push(
        `${entry.pilotName} has ${restDaysNeeded(serializeRosterEntry(entry), { ...campaign, currentDate: addCampaignDays(campaign.currentDate, ordered.days) })} days of rest left.`,
      );
    return serializeRosterEntry(entry);
  });

  const unitCombatStates = { ...current.unitCombatStates };
  // The order's result stands for a unit that was in the workshop.
  if (inShop) unitCombatStates[inShop] = after.unitCombatStates[inShop]!;
  const projection = after.rosterProjection!;
  return {
    company: current,
    notes: notes.length
      ? notes
      : ['The checks during these days found nothing to report.'],
    changes: {
      unitCombatStates,
      unitMaintenance: current.unitMaintenance,
      repairQueue: current.repairQueue,
      ...(campaign.options.soloDayCare && {
        capturedPeople: current.capturedPeople,
        capturedRansomOffer: current.capturedRansomOffer,
        prisoners: current.prisoners,
        prisonerRansomOffer: current.prisonerRansomOffer,
        prisonerCustody: current.prisonerCustody,
      }),
      // A vehicle's departed crew leave their seats.
      rosterProjection: withSettledCrews({
        ...projection,
        units: projection.units.map((unit) => {
          const state = unitCombatStates[unit.unitId];
          return state === after.unitCombatStates[unit.unitId]
            ? unit
            : {
                ...unit,
                readiness: deriveRosterReadiness(
                  state,
                  after.unitMaxStates?.[unit.unitId],
                ),
              };
        }),
        pilots,
      }),
    },
  };
}

/** What the elapsed days did to a person's fatigue, for the order's quote. */
export function fatigueNews(
  before: SerializedCampaignRosterEntry,
  after: SerializedCampaignRosterEntry,
): string[] {
  const news: string[] = [];
  if (after.fatigue !== before.fatigue)
    news.push(
      `${before.pilotName}'s fatigue drops from ${before.fatigue} to ${after.fatigue}.`,
    );
  if (before.recoveringFromFatigue && !after.recoveringFromFatigue)
    news.push(`${before.pilotName} is no longer fatigued.`);
  return news;
}
