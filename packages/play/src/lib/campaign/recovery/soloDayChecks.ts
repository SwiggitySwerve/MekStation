/**
 * The steps that roll dice during the days a Solo order takes: turnover,
 * maintenance checks and calendar events. A quote names them without rolling.
 * Accepting it runs them day by day with the processors any campaign day runs.
 * Prisoner and captive events are left out: the Solo desk cannot answer them.
 */
import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';
import type { Transaction } from '@/types/campaign/Transaction';
import type { IPilot } from '@/types/pilot';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { fatigueAfterDays } from '@/lib/campaign/fatigue/fatigue';
import { createMaintenanceProcessor } from '@/lib/campaign/maintenance/maintenanceProcessor';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { processCalendarEvents } from '@/lib/campaign/processors/randomEventsProcessor';
import {
  createTurnoverProcessor,
  shouldRunTurnover,
} from '@/lib/campaign/processors/turnoverProcessor';
import { recoverPilotOverTime } from '@/lib/campaign/recovery/soloPilotRecovery';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { formatCBills } from '@/types/campaign/Money';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { isUnitCombatReady } from '@/types/campaign/UnitCombatState';

/** What a turnover check changes on a roster entry. */
type Departure = Partial<
  Pick<ICampaignRosterEntry, 'status' | 'departureReason'>
>;

/**
 * Day processor stores held in memory. Roster patches are kept in `patches`;
 * the steps a Solo day runs never write the vault.
 */
export function soloDayStores(
  entries: readonly ICampaignRosterEntry[],
  vault: ReadonlyMap<string, IPilot>,
  patches = new Map<string, Departure>(),
  units: SerializedCampaignRosterState['units'] = [],
): ICampaignDayStores {
  return {
    roster: {
      getState: () => ({
        units,
        pilots: entries.map((entry) => ({
          ...entry,
          ...patches.get(entry.pilotId),
        })),
        applyPilotPatches: (
          next: ReadonlyMap<string, Partial<ICampaignRosterEntry>>,
        ) => {
          next.forEach(({ status, departureReason }, id) =>
            patches.set(id, { status, departureReason }),
          );
        },
      }),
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
  let clock = campaign.unitMaintenance;
  return dates.filter((date) => {
    const { unitMaintenance } = step.process(
      { ...campaign, currentDate: date, unitMaintenance: clock },
      date,
    ).campaign;
    clock = unitMaintenance;
    const today = day(date);
    return Object.values(unitMaintenance ?? {}).some(
      ({ lastCheck }) => lastCheck?.date === today,
    );
  });
}

/** What will be rolled or happen over the next `days` days, without doing it. */
export function previewSoloDayChecks(
  campaign: ICampaign,
  roster: SerializedCampaignRosterState,
  days: number,
): ISoloRecoveryQuote['checks'] {
  const { options } = campaign;
  if (!options.soloDayChecks) return undefined;
  const dates = Array.from({ length: days }, (_, index) =>
    addCampaignDays(campaign.currentDate, index),
  );
  const lines: string[] = [];
  const due = maintenanceDates(campaign, dates);
  if (due.length)
    lines.push(
      due.length > 4
        ? `Maintenance checks on ${due.length} days from ${day(due[0]!)} to ${day(due.at(-1)!)}.`
        : `Maintenance checks on ${due.map(day).join(', ')}.`,
    );
  const turnover = roster.pilots.some(
    ({ status }) => status === CampaignPilotStatus.Active,
  )
    ? dates.filter((date) => shouldRunTurnover(options, date))
    : [];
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

interface ISoloDayOutcome {
  /** Charged on top of the order's price and the days' pay. */
  readonly expenses: readonly Transaction[];
  readonly notes: readonly string[];
  readonly changes: Pick<
    SerializedCampaignBody,
    'unitCombatStates' | 'unitMaintenance' | 'repairQueue' | 'rosterProjection'
  >;
}

/**
 * Run the days' checks for an accepted order. `after` is the campaign with the
 * order's result and the days' rest; `afterDays` has pay and upkeep. The
 * unit under order that was not ready for battle is in the workshop, so it is
 * not checked. A unit that was ready is checked, and damage from a bad check
 * lands on top of the order's result.
 */
export function runSoloDayChecks({
  campaign,
  roster,
  vault,
  ordered,
  after,
  afterDays,
}: {
  readonly campaign: ICampaign;
  readonly roster: SerializedCampaignRosterState;
  readonly vault: ReadonlyMap<string, IPilot>;
  readonly ordered: {
    readonly unitId?: string;
    readonly days: number;
    readonly pilot?: { readonly pilotId: string };
  };
  readonly after: SerializedCampaignBody;
  readonly afterDays: (days: number) => ICampaign;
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
  const patches = new Map<string, Departure>();
  const expenses: Transaction[] = [];
  const notes: string[] = [];
  const unitName = new Map(
    roster.units.map((unit) => [unit.unitId, unit.unitName]),
  );

  for (let index = 0; index < ordered.days; index++) {
    const date = addCampaignDays(campaign.currentDate, index);
    // Everyone's rest up to and including today, then who has left so far.
    const entries = roster.pilots.map((entry) =>
      deserializeRosterEntry(
        fatigueAfterDays(
          entry.pilotId === ordered.pilot?.pilotId
            ? entry
            : recoverPilotOverTime(
                entry,
                index + 1,
                campaign.options.medicalSystem,
              ),
          campaign,
          index + 1,
        ),
      ),
    );
    const stores = soloDayStores(entries, vault, patches, roster.units);
    // The company's balance once this day is paid, less what the checks took.
    const paid = afterDays(index + 1).finances;
    const finances = expenses.reduce(
      (books, row) => ({
        ...books,
        balance: books.balance.subtract(row.amount),
      }),
      paid,
    );
    let today: ICampaign = { ...current, currentDate: date, finances };
    const take = (next: ICampaign) => {
      expenses.push(
        ...next.finances.transactions.slice(finances.transactions.length),
      );
      today = { ...next, finances };
    };

    // Turnover runs before maintenance, as the pipeline's phases order them.
    const turnover = createTurnoverProcessor(stores).process(today, date);
    take(turnover.campaign);
    for (const event of turnover.events) {
      const payout = Number(event.data?.payout ?? 0);
      notes.push(
        `${day(date)}: ${event.description}.` +
          (payout > 0 ? ` Paid ${formatCBills(payout)} on leaving.` : ''),
      );
    }
    const maintenance = createMaintenanceProcessor(stores).process(today, date);
    take(maintenance.campaign);
    for (const event of maintenance.events) {
      const id = String(event.data?.unitId);
      notes.push(
        `${day(date)}: ${event.description.replaceAll(id, unitName.get(id) ?? id)}`,
      );
    }
    if (campaign.options.useRandomEvents !== false) {
      const calendar = processCalendarEvents(today, date);
      take(calendar.campaign);
      for (const event of calendar.events)
        notes.push(`${day(date)}: ${event.title}: ${event.description}`);
    }
    current = today;
  }

  const unitCombatStates = { ...current.unitCombatStates };
  // The order's result stands for a unit that was in the workshop.
  if (inShop) unitCombatStates[inShop] = after.unitCombatStates[inShop]!;
  const projection = after.rosterProjection!;
  return {
    expenses,
    notes: notes.length
      ? notes
      : ['The checks during these days found nothing to report.'],
    changes: {
      unitCombatStates,
      unitMaintenance: current.unitMaintenance,
      repairQueue: current.repairQueue,
      rosterProjection: {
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
        pilots: projection.pilots.map((entry) => ({
          ...entry,
          ...patches.get(entry.pilotId),
        })),
      },
    },
  };
}
