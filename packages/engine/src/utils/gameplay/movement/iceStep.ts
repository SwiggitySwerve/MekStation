/**
 * Which steps may break the ice of a hex over water (MegaMek 48fcb2f64
 * MovePathHandler.java:1580-1612, 4193-4202). Rolls nothing;
 * `gameSessionIceStep.ts` plays it out.
 */
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type { ITerrainPsrMover } from './terrainPsrTriggers';

import { isSmallUnit } from '../infantry/identity';
import {
  hasTerrainFeature,
  waterDepthFromFeatures,
} from './terrainFeatureQueries';

/**
 * Whether a step into a hex with `entered` strains its ice. Infantry is too
 * light, and what flies or crosses a bridge does not touch it. A jump also
 * strains the ice under a bridge, and only ice over water of depth 1 or more.
 */
export function strainsIce(
  kind: string,
  entered: readonly ITerrainFeature[],
  unit: ITerrainPsrMover | undefined,
  movementMode?: string,
): boolean {
  if (
    !hasTerrainFeature(entered, TerrainType.Ice) ||
    !hasTerrainFeature(entered, TerrainType.Water) ||
    isSmallUnit(unit)
  )
    return false;
  if (kind === 'jump') return (waterDepthFromFeatures(entered) ?? 0) > 0;
  return (
    (kind === 'forward' || kind === 'lateral') &&
    movementMode !== 'vtol' &&
    movementMode !== 'wige' &&
    !hasTerrainFeature(entered, TerrainType.Bridge)
  );
}
