import React from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { IUnitGameState } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';

import { viewerKnownUnits } from '@/components/gameplay/fogVisibility';
import { hexEquals } from '@/utils/gameplay/hexMath';
import {
  resolveOccupiedLineOfSightContext,
  type IOccupiedLineOfSightContext,
} from '@/utils/gameplay/lineOfSight.occupied';

import type { HexMapDisplayProps } from './HexMapDisplay.types';

interface IHoverLosContext {
  readonly context: IOccupiedLineOfSightContext;
  readonly units: Readonly<Record<string, IUnitGameState>>;
}

/** One occupied LOS context per board state (grid, known units, rules). */
export function useHoverLosContext(
  combatState: HexMapDisplayProps['combatState'],
  tokens: readonly IUnitToken[],
  grid: IHexGrid,
  optionalRules: readonly string[] | undefined,
): IHoverLosContext | null {
  const units = combatState?.units;
  return React.useMemo(() => {
    if (!units) return null;
    const known = viewerKnownUnits(units, tokens);
    return {
      context: resolveOccupiedLineOfSightContext({
        grid,
        units: known,
        optionalRules,
      }),
      units: known,
    };
  }, [grid, optionalRules, tokens, units]);
}

/** The known unit at the hovered hex, preferring the active target. */
export function hoveredLosTargetId(
  known: Readonly<Record<string, IUnitGameState>> | undefined,
  hoveredHex: IHexCoordinate | null,
  preferredId: string | null | undefined,
): string | undefined {
  if (!known || !hoveredHex) return undefined;
  const preferred = preferredId ? known[preferredId] : undefined;
  if (preferred?.position && hexEquals(preferred.position, hoveredHex)) {
    return preferred.id;
  }
  for (const unit of Object.values(known)) {
    if (unit.position && hexEquals(unit.position, hoveredHex)) return unit.id;
  }
  return undefined;
}
