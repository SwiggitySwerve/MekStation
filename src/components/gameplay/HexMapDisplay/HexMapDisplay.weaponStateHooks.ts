import { useMemo } from 'react';

import type {
  IGameState,
  IHexCoordinate,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';
import { indirectReach } from '@/utils/gameplay/artillery/indirectFire';
import { isOperationalWeaponStatus } from '@/utils/gameplay/combatProjection';
import { selectCombatProjectionWeapons } from '@/utils/gameplay/combatProjection.weaponSelection';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { loadedStatus } from '@/utils/gameplay/mmlRounds';
import { representedWeaponMountArcs } from '@/utils/gameplay/weaponMountArcs';
import {
  firingArcToUiArc,
  type UiFiringArc,
} from '@/utils/overlays/arcClassifier';

export interface SelectedCombatProjectionState {
  readonly hasConfiguredWeaponList: boolean;
  readonly isWeaponCombatProjectionEnabled: boolean;
  readonly operationalWeapons: readonly IWeaponStatus[];
  readonly projectedCombatWeapons: readonly IWeaponStatus[];
}

export function useSelectedCombatProjectionState({
  combatState,
  selectedToken,
  selectedWeaponIds,
  unitWeapons,
}: {
  readonly combatState?: IGameState | null;
  readonly selectedToken: IUnitToken | null;
  readonly selectedWeaponIds: readonly string[];
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
}): SelectedCombatProjectionState {
  const selectedUnitWeapons = useMemo(() => {
    if (!selectedToken) return [];
    const { unitId } = selectedToken;
    return (unitWeapons[unitId] ?? []).map((weapon) =>
      loadedStatus(weapon, usableAmmo(combatState?.units[unitId])),
    );
  }, [combatState, selectedToken, unitWeapons]);
  const projectedCombatWeapons = useMemo(
    () => selectCombatProjectionWeapons(selectedUnitWeapons, selectedWeaponIds),
    [selectedUnitWeapons, selectedWeaponIds],
  );
  const hasConfiguredWeaponList =
    selectedToken !== null &&
    Object.prototype.hasOwnProperty.call(unitWeapons, selectedToken.unitId);
  const isWeaponCombatProjectionEnabled =
    hasConfiguredWeaponList &&
    (combatState === null ||
      combatState === undefined ||
      combatState.phase === GamePhase.WeaponAttack);
  const operationalWeapons = useMemo(
    () => projectedCombatWeapons.filter(isOperationalWeaponStatus),
    [projectedCombatWeapons],
  );

  return {
    hasConfiguredWeaponList,
    isWeaponCombatProjectionEnabled,
    operationalWeapons,
    projectedCombatWeapons,
  };
}

/**
 * How many hexes a weapon reaches. A piece's catalog ranges count map sheets,
 * so it reaches as far as its indirect fire does.
 */
function reachInHexes(weapon: IWeaponStatus): number {
  const shell = artilleryWeapon(weapon.id, weapon.name);
  if (shell?.mapSheets) return indirectReach(shell, []);
  return Math.max(weapon.ranges.long, weapon.ranges.extreme ?? 0);
}

export function useSelectedWeaponMaxRange({
  hasConfiguredWeaponList,
  operationalWeapons,
  selectedUnitPosition,
  attackRange,
  hexes,
}: {
  readonly hasConfiguredWeaponList: boolean;
  readonly operationalWeapons: readonly IWeaponStatus[];
  readonly selectedUnitPosition: IHexCoordinate | null;
  readonly attackRange: readonly IHexCoordinate[];
  /** Every hex of the board. */
  readonly hexes: readonly IHexCoordinate[];
}): number {
  return useMemo(() => {
    // The radius of a hexagon; the corners of a rectangle lie further out.
    const radius = Math.max(
      ...hexes.map((hex) => hexDistance(hex, { q: 0, r: 0 })),
    );
    if (hasConfiguredWeaponList) {
      if (operationalWeapons.length === 0) return radius;
      return Math.max(0, ...operationalWeapons.map(reachInHexes));
    }
    if (!selectedUnitPosition) return radius;
    // With no weapon data the overlay conveys facing alone. A board radius
    // measured from the actor cut off the far half for units near an edge.
    // The diameter covers every drawn hex without creating attack options.
    if (attackRange.length === 0) return radius * 2;
    return Math.max(
      0,
      ...attackRange.map((hex) => hexDistance(selectedUnitPosition, hex)),
    );
  }, [
    attackRange,
    hasConfiguredWeaponList,
    hexes,
    operationalWeapons,
    selectedUnitPosition,
  ]);
}

export function useSelectedWeaponVisibleFiringArcs({
  hasConfiguredWeaponList,
  operationalWeapons,
}: {
  readonly hasConfiguredWeaponList: boolean;
  readonly operationalWeapons: readonly IWeaponStatus[];
}): readonly UiFiringArc[] | undefined {
  return useMemo(() => {
    if (!hasConfiguredWeaponList) return undefined;
    const arcs = new Set<UiFiringArc>();
    for (const weapon of operationalWeapons) {
      const mountArcs = representedWeaponMountArcs(weapon);
      if (mountArcs === undefined) return undefined;
      for (const arc of mountArcs) arcs.add(firingArcToUiArc(arc));
    }
    return Array.from(arcs);
  }, [hasConfiguredWeaponList, operationalWeapons]);
}
