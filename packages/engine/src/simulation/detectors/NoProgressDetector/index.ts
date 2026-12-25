export type { BattleUnit, BattleState } from './types';
export { getUnitName } from './types';

export type { BattleStateSnapshot } from '../shared/snapshots';
export {
  snapshotsEqual,
  createSnapshot,
  serializeSnapshot,
} from '../shared/snapshots';
export { NoProgressDetector } from './detection';
