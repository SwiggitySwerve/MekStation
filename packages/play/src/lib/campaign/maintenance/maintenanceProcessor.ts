/**
 * Regular maintenance: every unit is checked once per cycle, and its quality
 * rises or falls. MekHQ e7adc2c6f Maintenance.java:75-260.
 *
 * The daily maintenance charge pays for it, so a check costs time and no
 * further money. Hired technicians do the work first; what they cannot do
 * comes out of the workshop's hours before repairs (`maintenanceHours.ts`).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IUnitMaintenance } from '@/types/campaign/quality/IUnitQuality';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { technicianTarget } from '@/lib/campaign/personnel/supportSkills';
import { maintenanceToday } from '@/lib/finances/FinanceService';
import { isSelfMaintained } from '@/lib/finances/maintenanceCost';
import { getAllUnits } from '@/types/campaign/Force';
import { NEW_UNIT_MAINTENANCE } from '@/types/campaign/quality/IUnitQuality';
import { getQualityLetter } from '@/types/campaign/quality/PartQuality';
import { isUnitCombatReady } from '@/types/campaign/UnitCombatState';
import {
  campaignUnitQuirks,
  getRuggedMaintenanceMultiplier,
  maintenanceQuirkModifiers,
} from '@/utils/gameplay/quirkModifiers';

import type { ICampaignDayStores } from '../campaignDayStores';

import { DayPhase, type IDayEvent, type IDayProcessor } from '../dayPipeline';
import { isActiveRefitOrder } from '../refit/refitPipeline';
import { createDailyRandom } from '../utils/campaignRng';
import { eraCheckModifier } from './eraModifier';
import {
  checkMaintenance,
  maintenanceModifiers,
  partCheckDamage,
} from './maintenanceCheck';
import { breakParts } from './maintenanceDamage';
import { maintenanceDamageText } from './maintenanceDamageText';
import { DEFAULT_DAILY_REPAIR_HOURS } from './maintenanceHours';
import { maintenanceLine } from './maintenanceReport';
import { planetWork } from './planetWork';
import { repairSite } from './repairSite';
import { hiredTechnicians, WORKSHOP_SKILL } from './technicians';

/** A roster unit's name, or its id when the roster does not know it. */
function unitNameOf(
  stores: Pick<ICampaignDayStores, 'roster'>,
  unitId: string,
): string {
  const { units } = stores.roster.getState();
  return units.find((unit) => unit.unitId === unitId)?.unitName ?? unitId;
}

const HOURS_PER_CHECK = 1;
const TECHNICIAN_HOURS = 8;
function maintainedUnits(campaign: ICampaign): readonly string[] {
  const root = campaign.forces.get(campaign.rootForceId);
  if (!root) return [];
  const refitting = new Set(
    (campaign.refitOrders ?? [])
      .filter(isActiveRefitOrder)
      .map(({ unitId }) => unitId),
  );
  return Array.from(new Set(getAllUnits(root, campaign.forces))).filter(
    (id) => {
      const state = campaign.unitCombatStates?.[id];
      return (
        !refitting.has(id) &&
        !isSelfMaintained(campaign, id) &&
        (!state || isUnitCombatReady(state))
      );
    },
  );
}

export function createMaintenanceProcessor(
  stores: Pick<ICampaignDayStores, 'roster'>,
): IDayProcessor {
  return {
    id: 'maintenance',
    phase: DayPhase.UNITS,
    displayName: 'Maintenance',

    process(campaign, date) {
      const { options } = campaign;
      const cycle = options.maintenanceCycleDays;
      if (!options.checkMaintenance || !(cycle > 0))
        return { events: [], campaign };

      // Off, the cycle stands still: nothing is counted or checked.
      const { runs, pace } = maintenanceToday(campaign, date);
      if (!runs) return { events: [], campaign };

      const day = date.toISOString().slice(0, 10);
      const unpaid =
        options.payForMaintenance && campaign.finances.balance.isNegative();
      const random = createDailyRandom(campaign, date, 'maintenance');
      const kept: Record<string, IUnitMaintenance> = {
        ...campaign.unitMaintenance,
      };
      const events: IDayEvent[] = [];
      const breakRandom = createDailyRandom(
        campaign,
        date,
        'maintenance-damage',
      );
      const states = { ...campaign.unitCombatStates };
      const tickets: IRepairTicket[] = [];
      // MekHQ multiplies a unit's minutes by this (Unit.java:8500-8510); a
      // check here takes one hour at 1.
      const hours = HOURS_PER_CHECK * (options.defaultMaintenanceTime ?? 1);
      // One entry for each check of work, the best technician's first.
      const hired = hiredTechnicians(stores.roster.getState().pilots)
        .map(technicianTarget)
        .sort((a, b) => a - b)
        .flatMap((target) =>
          Array<number>(Math.floor(TECHNICIAN_HOURS / hours)).fill(target),
        );
      let shiftHours = DEFAULT_DAILY_REPAIR_HOURS;
      const eraModifier = eraCheckModifier(campaign, date);

      for (const unitId of maintainedUnits(campaign)) {
        const { cycleLength: _, ...before }: IUnitMaintenance =
          kept[unitId] ?? NEW_UNIT_MAINTENANCE;
        if (before.countedOn === day) continue;
        const quirks = campaignUnitQuirks(
          options,
          campaign.unitMaxStates?.[unitId]?.maintenanceQuirks,
        );
        const rugged = getRuggedMaintenanceMultiplier(quirks);
        const length = rugged > 1 ? { cycleLength: cycle * rugged } : {};
        const cycleDays = before.cycleDays + pace;
        if (cycleDays < cycle * rugged) {
          kept[unitId] = { ...before, ...length, cycleDays, countedOn: day };
          continue;
        }

        const site = repairSite(campaign, unitId);
        const hiredSkill = hired.shift();
        const inShift = hiredSkill === undefined && shiftHours >= hours;
        const maintained = hiredSkill !== undefined || inShift;
        if (inShift) shiftHours -= hours;

        const modifiers = maintenanceQuirkModifiers(
          quirks,
          date.getUTCFullYear(),
        );
        const input = {
          quality: before.quality,
          techSkill: hiredSkill ?? (inShift ? WORKSHOP_SKILL : undefined),
          inShift,
          unpaid,
          eraModifier,
          quirkModifier: modifiers.reduce(
            (sum, { modifier }) => sum + modifier,
            0,
          ),
          site,
          planet: planetWork(campaign, unitId, date).modifiers,
          options,
        };
        const { quality, roll, targetNumber } = checkMaintenance(input, random);
        const limits = campaign.unitMaxStates?.[unitId];
        const broken = limits
          ? breakParts(
              limits,
              states[unitId],
              () =>
                partCheckDamage(
                  before.quality,
                  targetNumber,
                  breakRandom,
                  options.gentleMaintenanceDamage,
                ),
              day,
            )
          : undefined;
        if (broken) {
          states[unitId] = broken.state;
          tickets.push(...broken.tickets);
        }
        kept[unitId] = {
          ...length,
          quality,
          cycleDays: 0,
          countedOn: day,
          lastCheck: {
            date: day,
            maintained,
            shiftHours: inShift ? hours : 0,
            roll,
            targetNumber,
            qualityBefore: before.quality,
            ...(broken ? { damage: broken.damages } : {}),
            ...(modifiers.length > 0
              ? { quirks: modifiers.map(({ label }) => label) }
              : {}),
          },
        };
        const log = options.logMaintenance ?? false;
        if (log || quality !== before.quality || !maintained || broken) {
          const worse = quality < before.quality;
          const reversed = options.qualityNamesReversed;
          const damage =
            broken &&
            maintenanceDamageText(broken.damages, (location) =>
              location.replaceAll('_', ' '),
            );
          const changes = () =>
            [
              maintained
                ? undefined
                : `No technician had time to maintain ${unitId}.`,
              quality === before.quality
                ? undefined
                : `Maintenance ${worse ? 'lowered' : 'raised'} the quality of ${unitId} from ${getQualityLetter(before.quality, reversed)} to ${getQualityLetter(quality, reversed)}.`,
              damage && `A bad maintenance check damaged ${unitId}: ${damage}.`,
            ]
              .filter(Boolean)
              .join(' ');
          events.push({
            type: 'maintenance',
            // The logged line says all of the short sentences and more.
            description: log
              ? maintenanceLine({
                  unitName: unitNameOf(stores, unitId),
                  roll,
                  targetNumber,
                  modifiers: maintenanceModifiers(input),
                  quirks: modifiers.map(({ label }) => label),
                  before: before.quality,
                  after: quality,
                  maintained,
                  damage,
                  reversed,
                })
              : changes(),
            severity: worse || !maintained || broken ? 'warning' : 'info',
            data: { unitId, quality, roll, targetNumber },
          });
        }
      }
      return {
        events,
        campaign: {
          ...campaign,
          unitMaintenance: kept,
          ...(tickets.length
            ? {
                unitCombatStates: states,
                repairQueue: [...(campaign.repairQueue ?? []), ...tickets],
              }
            : {}),
        },
      };
    },
  };
}
