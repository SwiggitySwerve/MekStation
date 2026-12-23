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
import { DEFAULT_DAILY_REPAIR_HOURS } from './maintenanceHours';

const HOURS_PER_CHECK = 1;
const TECHNICIAN_HOURS = 8;
/** A regular technician; the game keeps no technician skill, as for doctors. */
const TECHNICIAN_SKILL = 7;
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
      let hiredHours =
        TECHNICIAN_HOURS *
        stores.roster
          .getState()
          .pilots.filter(
            ({ status, primaryRole }) =>
              status === CampaignPilotStatus.Active &&
              primaryRole !== undefined &&
              TECHNICIANS.includes(primaryRole),
          ).length;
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

        const hired = hiredHours >= HOURS_PER_CHECK;
        const maintained = hired || shiftHours >= HOURS_PER_CHECK;
        if (hired) hiredHours -= HOURS_PER_CHECK;
        else if (maintained) shiftHours -= HOURS_PER_CHECK;

        const modifiers = maintenanceQuirkModifiers(
          quirks,
          date.getUTCFullYear(),
        );
        const { quality, roll, targetNumber } = checkMaintenance(
          {
            quality: before.quality,
            techSkill: maintained ? TECHNICIAN_SKILL : undefined,
            unpaid,
            quirkModifier: modifiers.reduce(
              (sum, { modifier }) => sum + modifier,
              0,
            ),
          },
          random,
        );
        kept[unitId] = {
          ...length,
          quality,
          cycleDays: 0,
          countedOn: day,
          lastCheck: {
            date: day,
            maintained,
            shiftHours: maintained && !hired ? HOURS_PER_CHECK : 0,
            roll,
            targetNumber,
            qualityBefore: before.quality,
            ...(modifiers.length > 0
              ? { quirks: modifiers.map(({ label }) => label) }
              : {}),
          },
        };
        if (quality !== before.quality || !maintained) {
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
            ]
              .filter(Boolean)
              .join(' '),
            severity: worse || !maintained ? 'warning' : 'info',
            data: { unitId, quality, roll, targetNumber },
          });
        }
      }
      return { events, campaign: { ...campaign, unitMaintenance: kept } };
    },
  };
}
