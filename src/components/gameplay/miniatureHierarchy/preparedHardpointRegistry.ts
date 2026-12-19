/**
 * Validated hardpoint-table registry for prepared weapon-mount bodies, loaded
 * from the generated `data/preparedHardpoints.json`.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import preparedHardpointsJson from './data/preparedHardpoints.json';
import {
  createHardpointRegistry,
  type IHardpointRegistry,
} from './hardpointRegistry';

export const PREPARED_HARDPOINTS: IHardpointRegistry = createHardpointRegistry(
  preparedHardpointsJson,
);
