/**
 * Validated hardpoint-table registry for prepared weapon-mount bodies, loaded
 * from the generated `data/preparedHardpoints.json`.
 */
import preparedHardpointsJson from './data/preparedHardpoints.json';
import {
  createHardpointRegistry,
  type IHardpointRegistry,
} from './hardpointRegistry';

export const PREPARED_HARDPOINTS: IHardpointRegistry = createHardpointRegistry(
  preparedHardpointsJson,
);
