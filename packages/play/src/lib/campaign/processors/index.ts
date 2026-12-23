export { createHealingProcessor } from './healingProcessor';
export { contractProcessor } from './contractProcessor';
export { contractEventsProcessor } from './contractEventsProcessor';
export { contractMoraleProcessor } from './contractMoraleProcessor';
export {
  createPostBattleProcessor,
  applyPostBattle,
  registerPostBattleProcessor,
} from './postBattleProcessor';
export type {
  IPostBattleApplied,
  IPostBattleCampaignExtensions,
  ICampaignWithBattleState,
} from './postBattleProcessor';
export { createDailyCostsProcessor } from './dailyCostsProcessor';
export { createFinancialProcessor } from './financialProcessor';
export { repairProgressProcessor } from './repairProgressProcessor';
export { registerAcquisitionProcessor } from './acquisitionProcessor';
export {
  createAutoAwardsProcessor,
  persistDayAwardGrants,
} from './autoAwardsProcessor';
export { createRandomEventsProcessor } from './randomEventsProcessor';
export {
  unitMarketProcessor,
  personnelMarketProcessor,
  contractMarketProcessor,
} from './marketProcessors';
export {
  registerBuiltinProcessors,
  _resetBuiltinRegistration,
} from './processorRegistration';
