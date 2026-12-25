export { contractProcessor } from './contractProcessor';
export { createDailyCostsProcessor } from './dailyCostsProcessor';
export { repairProgressProcessor } from './repairProgressProcessor';
export {
  createAutoAwardsProcessor,
  persistDayAwardGrants,
} from './autoAwardsProcessor';
export {
  registerBuiltinProcessors,
  _resetBuiltinRegistration,
} from './processorRegistration';
