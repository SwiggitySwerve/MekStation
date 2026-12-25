import type { ICampaignDayStores } from '../campaignDayStores';

import { restockProcessor } from '../acquisition/autoLogistics';
import { getDayPipeline, type IDayProcessor } from '../dayPipeline';
import { createFatigueProcessor } from '../fatigue/fatigueProcessor';
import { createMaintenanceProcessor } from '../maintenance/maintenanceProcessor';
import { createAcquisitionProcessor } from './acquisitionProcessor';
import { createAgingProcessor } from './agingProcessor';
import { createAutoAwardsProcessor } from './autoAwardsProcessor';
import { contractEventsProcessor } from './contractEventsProcessor';
import { contractMoraleProcessor } from './contractMoraleProcessor';
import { contractProcessor } from './contractProcessor';
import { createDailyCostsProcessor } from './dailyCostsProcessor';
import { factionStandingProcessor } from './factionStandingProcessor';
import { createFinancialProcessor } from './financialProcessor';
import { financialYearProcessor } from './financialYearProcessor';
import { createHealingProcessor } from './healingProcessor';
import { createInventoryProjectionProcessor } from './inventoryProjectionProcessor';
import { createLapsedCommanderProcessor } from './lapsedCommanderProcessor';
import {
  createContractMarketProcessor,
  createUnitMarketProcessor,
  crewOf,
  personnelMarketProcessor,
} from './marketProcessors';
import { moraleProcessor } from './moraleProcessor';
import { createPostBattleProcessor } from './postBattleProcessor';
import { createProfitShareProcessor } from './profitShareProcessor';
import { createRandomEventsProcessor } from './randomEventsProcessor';
import { createRefitProcessor } from './refitProcessor';
import { repairProgressProcessor } from './repairProgressProcessor';
import { repairQueueBuilderProcessor } from './repairQueueBuilderProcessor';
import { salvageProcessor } from './salvageProcessor';
import { scenarioEncounterBridgeProcessor } from './scenarioEncounterBridgeProcessor';
import { scenarioGenerationProcessor } from './scenarioGenerationProcessor';
import { createServiceProcessor } from './serviceProcessor';
import { createTurnoverProcessor } from './turnoverProcessor';
import { createVocationalTrainingProcessor } from './vocationalTrainingProcessor';

let registered = false;

/**
 * Every built-in day processor: the one list a campaign day runs, whether it
 * is played, jumped over by the game master or rehearsed (dayRehearsal).
 *
 * The pipeline executes processors sorted by `phase` (ascending), so
 * registration order here is purely cosmetic — the canonical execution
 * order is determined by each processor's `phase` value. The
 * rule "Day Advancement Applies Pending Outcomes" requires:
 *
 *   1. postBattleProcessor       (phase = MISSIONS - 50 = 350)
 *   2. salvageProcessor          (phase = MISSIONS - 25 = 375)
 *   3. repairQueueBuilderProcessor (phase = MISSIONS - 10 = 390)
 *   4. contractProcessor         (phase = MISSIONS = 400)
 *      contractMoraleProcessor   (phase = MISSIONS + 10 = 410, monthly)
 *      contractEventsProcessor   (phase = MISSIONS + 20 = 420, monthly)
 *   5. healingProcessor          (phase = PERSONNEL = 100, runs earlier
 *      because it doesn't depend on combat outcomes)
 *   6. dailyCostsProcessor       (phase = FINANCES = 700)
 *   7. randomEventsProcessor / market processors (phase = EVENTS = 800)
 *
 * The repair queue must be built before contracts are processed.
 *
 * `stores` is the roster and vault every day reads and writes.
 */
export function builtinProcessors(
  stores: ICampaignDayStores,
): readonly IDayProcessor[] {
  return [
    createPostBattleProcessor(stores),
    salvageProcessor,
    repairQueueBuilderProcessor,
    // Maintenance takes its hours from the shift before repairs use the rest.
    createMaintenanceProcessor(stores),
    repairProgressProcessor,
    createHealingProcessor(stores),
    // Before turnover, which counts the fatigue left after Monday's recovery.
    createFatigueProcessor(stores),
    createAgingProcessor(stores),
    contractProcessor,
    // Monthly enemy-morale check (phase MISSIONS + 10): after post-battle and the
    // expiry pass, before scenario generation reads the level. CampaignNewDayManager
    // .java:1264-1271 (e7adc2c).
    contractMoraleProcessor,
    contractEventsProcessor,
    createServiceProcessor(stores),
    createProfitShareProcessor(stores),
    // Before the day's own charges, which belong to the next year.
    financialYearProcessor,
    createDailyCostsProcessor(stores),
    // Per audit finding D-2 (2026-06-09): the role-based financial
    // processor (phase FINANCES, same as dailyCosts) was shipped and
    // unit-tested but never registered here. The two finance processors
    // are mutually exclusive via `options.useRoleBasedSalaries` —
    // dailyCosts no-ops when the flag is true, financial no-ops when it
    // is false — so registering both never double-charges. This mirrors
    // MekHQ's `finances.newDay` running after personnel/markets/units.
    createFinancialProcessor(stores),
    createAutoAwardsProcessor(stores),
    // Per audit finding D-2: turnover (phase PERSONNEL) registers after
    // healing and auto-awards so departures are evaluated against the
    // day's settled personnel state — MekHQ runs retirement/turnover
    // bookkeeping inside personnel processing after per-person medical
    // work, and turnover payouts must debit the balance before the
    // FINANCES phase settles the day's books.
    createTurnoverProcessor(stores),
    // Orders for stores are placed before the day's orders are looked for.
    restockProcessor,
    createAcquisitionProcessor(stores),
    // The refit
    // processor runs in DayPhase.UNITS (alongside maintenance/repair work);
    // the morale processor runs in DayPhase.EVENTS, after the battle-effects
    // block and daily costs so the day's victory/defeat/pay/desertion
    // signals are settled before morale is evaluated.
    createRefitProcessor(stores),
    moraleProcessor,
    // Per audit finding D-2: vocational training (phase EVENTS per the
    // module's own contract) registers after morale — it is independent
    // personnel-progression bookkeeping (roster-store timer/XP patches)
    // with no dependency on the day's other EVENTS processors.
    createVocationalTrainingProcessor(stores),
    createRandomEventsProcessor(stores),
    createUnitMarketProcessor(() => crewOf(stores)),
    personnelMarketProcessor,
    createContractMarketProcessor(stores),
    // Scenario generation (phase EVENTS)
    // emits `scenario_generated`; the bridge (phase EVENTS + 10) consumes
    // those events into launchable encounters. Both are registered here
    // so the campaign combat loop is wired by default. The inventory
    // projection (phase CLEANUP) runs last, after the battle-effects block.
    scenarioGenerationProcessor,
    // Per audit finding D-2: faction standing (phase EVENTS) registers
    // last among EVENTS-phase processors, mirroring MekHQ where
    // `performFactionStandingChecks` is the final processing step of the
    // day (after random events and finances). The bridge (EVENTS + 10)
    // and inventory projection (CLEANUP) still sort after it by phase.
    factionStandingProcessor,
    scenarioEncounterBridgeProcessor,
    createInventoryProjectionProcessor(stores),
    // After every step that changes a person's status.
    createLapsedCommanderProcessor(stores),
  ];
}

/**
 * Register `builtinProcessors` with the pipeline registry. Only the first call
 * registers, so its stores stay until `_resetBuiltinRegistration`.
 */
export function registerBuiltinProcessors(stores: ICampaignDayStores): void {
  if (registered) return;
  builtinProcessors(stores).forEach(getDayPipeline().register);
  registered = true;
}

export function _resetBuiltinRegistration(): void {
  registered = false;
}
