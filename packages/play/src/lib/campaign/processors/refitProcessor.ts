/**
 * Refit Day Processor — day-pipeline integration
 *
 * Advances each `in-progress` refit order on the campaign by the day's
 * available tech-hours, mirroring how repair tickets are worked.
 * An order gets no hours while
 * parts it ordered have not arrived (`refitDelivery.ts`). When a refit's
 * `hoursCompleted` reaches its `estimatedHours` the order completes: the
 * unit's repair limits and any damage still to repair move to the order's
 * saved design (`refitDesign.ts`), repairs of parts it no longer has are
 * cancelled, the systems it took off go into stores (`refitTakenOff.ts`), work
 * beyond Class B lowers its quality by one level, its campaign
 * configuration
 * (`campaign.unitConfigurations[unitId]`) becomes the order's
 * `targetConfiguration`, and a day event is emitted. The roster is not part
 * of the campaign: the day's install moves the roster unit to the design
 * (`campaignDayCommit.ts`).
 *
 * An order from before designs were recorded is cancelled with a warning:
 * it never said where weapons and armor go, so the unit keeps its design.
 *
 * Phase: UNITS — the "maintenance, parts, refits" block. A campaign with
 * no `in-progress` refit orders is a no-op (reference equality preserved).
 *
 * Each order gets `DEFAULT_DAILY_REFIT_HOURS` a day, whatever repairs use, so
 * that refits progress without taking hours from repairs.
 *
 * @module lib/campaign/processors/refitProcessor
 */

import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRefitOrder, IRefitTargetDesign } from '@/types/campaign/Refit';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { NEW_UNIT_MAINTENANCE } from '@/types/campaign/quality/IUnitQuality';
import { degradeQuality } from '@/types/campaign/quality/PartQuality';

import {
  DayPhase,
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import { addInventoryItem } from '../partsInventory';
import { refitTarget, rollRefitCheck } from '../refit/refitCheck';
import { refitClassLabel } from '../refit/refitClass';
import { refitWait } from '../refit/refitDelivery';
import { refittedCombatState, refitDesignName } from '../refit/refitDesign';
import {
  DEFAULT_DAILY_REFIT_HOURS,
  applyRefitHours,
  cancelRefitOrder,
  getConflictingRefitUnitIds,
  isActiveRefitOrder,
} from '../refit/refitPipeline';
import { sparesForStores } from '../refit/refitTakenOff';
import { refitTechnicians } from '../refit/refitTechnicians';
import { cancelRepairsOfRemovedParts } from '../repair/repairQueueBuilder.reconcile';
import { createDailyRandom } from '../utils/campaignRng';

/**
 * Day-pipeline processor: advances every `in-progress` refit order by the
 * day's available tech-hours and completes a refit when its hour budget is
 * met.
 *
 * Runs in `DayPhase.UNITS`. Order-tolerant: it only depends on
 * `campaign.refitOrders` being populated by the time it runs.
 */
export const createRefitProcessor = (
  stores: Pick<ICampaignDayStores, 'roster'>,
): IDayProcessor => ({
  id: 'refit',
  phase: DayPhase.UNITS,
  displayName: 'Unit Refit',

  process(campaign: ICampaign): IDayProcessorResult {
    const orders = campaign.refitOrders ?? [];

    // Fast exit — no in-progress refits means nothing to do.
    const hasActive = orders.some(isActiveRefitOrder);
    if (!hasActive) {
      return { events: [], campaign };
    }

    const events: IDayEvent[] = [];
    const conflictingUnitIds = getConflictingRefitUnitIds(orders);
    for (const unitId of conflictingUnitIds) {
      events.push({
        type: 'refit-conflict',
        severity: 'warning',
        description: `Multiple open refits pause ${unitId} until only one remains.`,
      });
    }
    const existingConfigs = campaign.unitConfigurations ?? {};
    const nextConfigs: Record<string, MechBuildConfig> = { ...existingConfigs };
    const designs = new Map<string, IRefitTargetDesign>();
    let { unitMaintenance, partsInventory } = campaign;

    const technicians = refitTechnicians(
      orders,
      stores.roster.getState().pilots,
    );

    const nextOrders: IRefitOrder[] = orders.map((order) => {
      if (!isActiveRefitOrder(order) || conflictingUnitIds.has(order.unitId)) {
        return order;
      }

      const { targetDesign } = order;
      if (!targetDesign) {
        events.push({
          type: 'refit-cancelled',
          description:
            'A refit was cancelled: it was ordered before refits recorded weapons and armor placement. Order it again from the Mech Bay.',
          severity: 'warning',
          data: { refitOrderId: order.id, unitId: order.unitId },
        });
        return cancelRefitOrder(order);
      }

      // No hour is worked until the ordered parts are in (`refitDelivery.ts`).
      if (refitWait(campaign, order.id)) return order;

      let result = applyRefitHours(order, DEFAULT_DAILY_REFIT_HOURS);
      if (
        result.completed &&
        order.difficulty !== undefined &&
        !order.failedCheck
      ) {
        const target = refitTarget(
          campaign,
          technicians.get(order.id),
          order.unitId,
          order.difficulty,
        );
        const { roll, passed } = rollRefitCheck(
          target,
          createDailyRandom(
            campaign,
            campaign.currentDate,
            `refit:${order.id}`,
          ),
        );
        if (!passed) {
          events.push({
            type: 'refit-check-failed',
            description: `The refit to ${refitDesignName(targetDesign)} failed its technician's roll (${roll}, needed ${target}) and starts over.`,
            severity: 'warning',
            data: { refitOrderId: order.id, unitId: order.unitId },
          });
          // What is left of the day goes into the second try.
          result = applyRefitHours(
            { ...order, hoursCompleted: 0, failedCheck: true },
            DEFAULT_DAILY_REFIT_HOURS - result.hoursConsumed,
          );
        }
      }

      if (result.completed) {
        designs.set(order.unitId, targetDesign);
        nextConfigs[order.unitId] = order.targetConfiguration;
        const kept = unitMaintenance?.[order.unitId] ?? NEW_UNIT_MAINTENANCE;
        const spares = sparesForStores(order, {
          state: campaign.unitCombatStates?.[order.unitId],
          limits: campaign.unitMaxStates?.[order.unitId],
          quality: kept.quality,
          date: campaign.currentDate,
        });
        for (const lot of spares)
          partsInventory = addInventoryItem(partsInventory, lot);
        const stored = spares.map(({ quantity, partName }) =>
          quantity > 1 ? `${quantity} × ${partName}` : partName,
        );
        events.push({
          type: 'refit-completed',
          description: `Refit to ${refitDesignName(targetDesign)} completed (${refitClassLabel(order.refitClass)})${stored.length > 0 ? `. Put in stores: ${stored.join('; ')}` : ''}`,
          severity: 'info',
          data: {
            refitOrderId: order.id,
            unitId: order.unitId,
            refitClass: order.refitClass,
            estimatedHours: order.estimatedHours,
          },
        });
        const quality = degradeQuality(kept.quality);
        if (order.costsQuality && quality !== kept.quality) {
          unitMaintenance = {
            ...unitMaintenance,
            [order.unitId]: { ...kept, quality },
          };
          events.push({
            type: 'refit-quality-lost',
            description: `${refitDesignName(targetDesign)} drops to quality ${quality}: ${refitClassLabel(order.refitClass)} work was done without a refit kit.`,
            severity: 'warning',
            data: { refitOrderId: order.id, unitId: order.unitId },
          });
        }
      } else {
        events.push({
          type: 'refit-progressed',
          description: `Refit to ${refitDesignName(targetDesign)} advanced ${result.hoursConsumed}h (${result.order.hoursCompleted}/${order.estimatedHours}h)`,
          severity: 'info',
          data: {
            refitOrderId: order.id,
            unitId: order.unitId,
            hoursConsumed: result.hoursConsumed,
            hoursCompleted: result.order.hoursCompleted,
            estimatedHours: order.estimatedHours,
          },
        });
      }

      return result.completed
        ? { ...result.order, completedOn: campaign.currentDate.toISOString() }
        : result.order;
    });

    const unitCombatStates = { ...campaign.unitCombatStates };
    const unitMaxStates = { ...campaign.unitMaxStates };
    let repairQueue = campaign.repairQueue;
    for (const [unitId, design] of Array.from(designs)) {
      const state = unitCombatStates[unitId];
      if (state) {
        const refitted = refittedCombatState(
          state,
          unitMaxStates[unitId],
          design,
        );
        unitCombatStates[unitId] = refitted;
        repairQueue =
          repairQueue &&
          cancelRepairsOfRemovedParts(repairQueue, state, refitted);
      }
      unitMaxStates[unitId] = design.limits;
    }

    const updatedCampaign: ICampaign = {
      ...campaign,
      refitOrders: nextOrders,
      unitConfigurations: nextConfigs,
      ...(unitMaintenance && { unitMaintenance }),
      ...(partsInventory && { partsInventory }),
      ...(designs.size > 0 ? { unitCombatStates, unitMaxStates } : {}),
      ...(repairQueue ? { repairQueue } : {}),
    };

    return { events, campaign: updatedCampaign };
  },
});
