export type {
  BasicBattleState as BattleState,
  BasicBattleUnit as BattleUnit,
} from '../shared/battleState';
export { getUnitName } from '../shared/battleState';

export type { BattleStateSnapshot } from '../shared/snapshots';
export {
  snapshotsEqual,
  createSnapshot,
  serializeSnapshot,
} from '../shared/snapshots';
export { StateCycleDetector } from './detection';
