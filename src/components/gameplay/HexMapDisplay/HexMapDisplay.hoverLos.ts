/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import { useMemo } from 'react';

import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';
import type { IOccupiedLineOfSightContext } from '@/utils/gameplay/lineOfSight.occupied';

import { viewerKnownUnits } from '@/components/gameplay/fogVisibility';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';
import { resolveOccupiedLineOfSightContext } from '@/utils/gameplay/lineOfSight.occupied';

import type { HexMapDisplayProps } from './HexMapDisplay.types';

export interface IMapLosContext {
  readonly context: IOccupiedLineOfSightContext;
  readonly units: Readonly<Record<string, IUnitGameState>>;
  readonly targets: ReadonlyMap<string, string>;
  readonly observerId?: string;
}

/**
 * One occupied grid for sight areas and single-target traces. Move only the
 * observer in this projection. Its old hex must not retain its footprint.
 */
export function useMapLosContext({
  combatState,
  tokens,
  grid,
  optionalRules,
  observerId,
  origin,
  targetUnitId,
}: Pick<
  HexMapDisplayProps,
  'combatState' | 'optionalRules' | 'targetUnitId'
> & {
  tokens: readonly IUnitToken[];
  grid: IHexGrid;
  observerId?: string;
  origin?: IHexCoordinate | null;
}): IMapLosContext {
  const units = combatState?.units;
  return useMemo(() => {
    const known = units ? viewerKnownUnits(units, tokens) : {};
    const observer = observerId ? known[observerId] : undefined;
    const projected =
      origin && observer?.position && !hexEquals(origin, observer.position)
        ? { ...known, [observer.id]: { ...observer, position: origin } }
        : known;
    const targets = new Map<string, string>();
    for (const unit of Object.values(projected)) {
      if (!unit.position) continue;
      const key = coordToKey(unit.position);
      if (!targets.has(key) || unit.id === targetUnitId)
        targets.set(key, unit.id);
    }
    return {
      context: resolveOccupiedLineOfSightContext({
        grid,
        units: projected,
        optionalRules,
      }),
      units: projected,
      observerId: observer?.id,
      targets,
    };
  }, [grid, optionalRules, tokens, units, observerId, origin, targetUnitId]);
}
