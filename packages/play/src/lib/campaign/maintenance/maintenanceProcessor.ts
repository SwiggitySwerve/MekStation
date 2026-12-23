/**
 * Regular maintenance: every unit is checked once per cycle, and its quality
 * rises or falls. MekHQ e7adc2c6f Maintenance.java:75-260.
 *
 * The daily maintenance charge pays for it, so a check costs time and no
 * further money. Hired technicians do the work first; what they cannot do
 * comes out of the workshop's hours before repairs (`maintenanceHours.ts`).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IMaintenanceDamage,
  IUnitMaintenance,
} from '@/types/campaign/quality/IUnitQuality';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { technicianTarget } from '@/lib/campaign/personnel/supportSkills';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CONTRACT_TYPE_DEFINITIONS } from '@/types/campaign/contracts/contractTypes';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { getAllUnits } from '@/types/campaign/Force';
import { NEW_UNIT_MAINTENANCE } from '@/types/campaign/quality/IUnitQuality';
import { isUnitCombatReady } from '@/types/campaign/UnitCombatState';
import {
  campaignUnitQuirks,
  maintenanceCycleMultiplier,
  maintenanceQuirkModifiers,
} from '@/utils/gameplay/quirkModifiers';

import type { ICampaignDayStores } from '../campaignDayStores';

import { selectActiveContracts } from '../campaignCommandSelectors';
import { DayPhase, type IDayEvent, type IDayProcessor } from '../dayPipeline';
import { isActiveRefitOrder } from '../refit/refitPipeline';
import { createDailyRandom } from '../utils/campaignRng';
import { checkMaintenance } from './maintenanceCheck';
import { breakPart } from './maintenanceDamage';
import { DEFAULT_DAILY_REPAIR_HOURS } from './maintenanceHours';

const HOURS_PER_CHECK = 1;
const TECHNICIAN_HOURS = 8;
/** What the workshop needs on two dice without hired technicians. */
const WORKSHOP_SKILL = 7;
const QUIET_DAY = 0.25;

const TECHNICIANS: readonly CampaignPersonnelRole[] = [
  CampaignPersonnelRole.TECH,
  CampaignPersonnelRole.MEK_TECH,
];

/** Days in a contract that is not garrison duty count in full. */
function dayWeight(campaign: ICampaign): number {
  return selectActiveContracts(campaign).some(
    ({ atbContractType: type }) =>
      !type || CONTRACT_TYPE_DEFINITIONS[type].group !== 'garrison',
  )
    ? 1
    : QUIET_DAY;
}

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
      return !refitting.has(id) && (!state || isUnitCombatReady(state));
    },
  );
}

const maintenanceDamageText = (
  unitId: string,
  { kind, location, points }: IMaintenanceDamage,
): string =>
  `A bad maintenance check damaged ${unitId}: ${points} point${points === 1 ? '' : 's'} of ${kind} (${location.replaceAll('_', ' ')}).`;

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

      const day = date.toISOString().slice(0, 10);
      const weight = dayWeight(campaign);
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
      // One entry for each hour of work, the best technician's first.
      const hired = stores.roster
        .getState()
        .pilots.filter(
          ({ status, primaryRole }) =>
            status === CampaignPilotStatus.Active &&
            primaryRole !== undefined &&
            TECHNICIANS.includes(primaryRole),
        )
        .map(technicianTarget)
        .sort((a, b) => a - b)
        .flatMap((target) =>
          Array<number>(TECHNICIAN_HOURS / HOURS_PER_CHECK).fill(target),
        );
      let shiftHours = DEFAULT_DAILY_REPAIR_HOURS;

      for (const unitId of maintainedUnits(campaign)) {
        const { cycleLength: _, ...before }: IUnitMaintenance =
          kept[unitId] ?? NEW_UNIT_MAINTENANCE;
        if (before.countedOn === day) continue;
        const quirks = campaignUnitQuirks(
          options,
          campaign.unitMaxStates?.[unitId]?.maintenanceQuirks,
        );
        const rugged = maintenanceCycleMultiplier(quirks);
        const length = rugged > 1 ? { cycleLength: cycle * rugged } : {};
        const cycleDays = before.cycleDays + weight;
        if (cycleDays < cycle * rugged) {
          kept[unitId] = { ...before, ...length, cycleDays, countedOn: day };
          continue;
        }

        const hiredSkill = hired.shift();
        const inShift =
          hiredSkill === undefined && shiftHours >= HOURS_PER_CHECK;
        const maintained = hiredSkill !== undefined || inShift;
        if (inShift) shiftHours -= HOURS_PER_CHECK;

        const modifiers = maintenanceQuirkModifiers(
          quirks,
          date.getUTCFullYear(),
        );
        const {
          quality,
          roll,
          targetNumber,
          damage: points,
        } = checkMaintenance(
          {
            quality: before.quality,
            techSkill: hiredSkill ?? (inShift ? WORKSHOP_SKILL : undefined),
            unpaid,
            quirkModifier: modifiers.reduce(
              (sum, { modifier }) => sum + modifier,
              0,
            ),
          },
          random,
        );
        const limits = campaign.unitMaxStates?.[unitId];
        const broken =
          points > 0 && limits
            ? breakPart(limits, states[unitId], points, day, breakRandom)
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
            shiftHours: inShift ? HOURS_PER_CHECK : 0,
            roll,
            targetNumber,
            qualityBefore: before.quality,
            ...(broken ? { damage: broken.damage } : {}),
            ...(modifiers.length > 0
              ? { quirks: modifiers.map(({ label }) => label) }
              : {}),
          },
        };
        if (quality !== before.quality || !maintained || broken) {
          const worse = quality < before.quality;
          events.push({
            type: 'maintenance',
            description: [
              maintained
                ? undefined
                : `No technician had time to maintain ${unitId}.`,
              quality === before.quality
                ? undefined
                : `Maintenance ${worse ? 'lowered' : 'raised'} the quality of ${unitId} from ${before.quality} to ${quality}.`,
              broken && maintenanceDamageText(unitId, broken.damage),
            ]
              .filter(Boolean)
              .join(' '),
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
