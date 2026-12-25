/** How platoons and squads set mines off and take the blast. */
import type { IHexCoordinate, IUnitGameState } from '@/types/gameplay';

import { entryAt } from '@/utils/indexed';

import type { IMineHost } from './mineEntry';

import { isSmallUnit } from '../infantry/identity';
import { squadAltitude } from '../movement/squadFlight';
import { hasSPA } from '../spaModifiers/canonicalize';

/** The motion a platoon or squad was built with, when it matters to a mine. */
function motionOf({ combatState }: IUnitGameState): string | undefined {
  return combatState?.kind === 'platoon' || combatState?.kind === 'squad'
    ? combatState.state.motion
    : undefined;
}

/**
 * Whether infantry is in the air, where no mine reaches it
 * (TWGameManager.java:7961-7964). A game state does not know the air, so
 * powered-flight wings count without any too.
 */
export function infantryFlies(unit: IUnitGameState): boolean {
  return (
    (motionOf(unit) === 'vtol' && squadAltitude(unit) !== 0) ||
    (unit.combatState?.kind === 'platoon' &&
      hasSPA(unit.abilities ?? [], 'pl_flight'))
  );
}

/** Hover platoons skim over mines as hover vehicles do. */
export function infantrySkims(unit: IUnitGameState): boolean {
  return motionOf(unit) === 'hover';
}

/** +1 for infantry, +1 with a comm implant (TWGameManager.java:8085-8097). */
export function infantryMineModifier(unit: IUnitGameState): number {
  if (!isSmallUnit(unit)) return 0;
  const abilities = unit.abilities ?? [];
  return hasSPA(abilities, 'comm_implant') ||
    hasSPA(abilities, 'boost_comm_implant')
    ? 2
    : 1;
}

/** The field's strength in blows of `cluster` on the unit's own table. */
export function blastInfantry(
  host: IMineHost,
  unitId: string,
  hex: IHexCoordinate,
  strength: number,
  cluster: number,
): void {
  for (let left = strength; left > 0; left -= cluster) {
    if (entryAt(host.state().units, unitId).destroyed) return;
    host.strikeUnit(unitId, Math.min(cluster, left), hex);
  }
}
