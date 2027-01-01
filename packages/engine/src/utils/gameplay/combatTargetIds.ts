import type {
  IEnvironmentalConditions,
  IGameSession,
  IHexGrid,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';

import { boardHexes, sizeOfGrid } from './boardShape';
import { deriveCombatRangeHexes } from './combatProjection.rangeHex';
import { combatProjectionStateInputs } from './combatProjection.state';
import { targetIdsAtHex } from './combatProjection.targeting';
import { selectCombatProjectionWeapons } from './combatProjection.weaponSelection';

interface IDeriveValidWeaponTargetIdsParams {
  readonly currentState: IGameSession['currentState'];
  readonly selectedUnitId: string | null;
  readonly tokens: readonly IUnitToken[];
  readonly grid: IHexGrid | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
}

export function deriveValidWeaponTargetIds({
  currentState,
  selectedUnitId,
  tokens,
  grid,
  unitWeapons,
  selectedWeaponIds,
  optionalRules,
  environmentalConditions,
}: IDeriveValidWeaponTargetIdsParams): readonly string[] {
  if (
    currentState.phase !== GamePhase.WeaponAttack ||
    !selectedUnitId ||
    !grid
  ) {
    return [];
  }

  const attacker = tokens.find((token) => token.unitId === selectedUnitId);
  if (!attacker) return [];

  const targetIds = new Set<string>();
  const projectedWeapons = selectCombatProjectionWeapons(
    unitWeapons[selectedUnitId] ?? [],
    selectedWeaponIds,
  );
  // Only a hex with a contact can name a target. The ranges of the whole
  // board are the map's to work out, once.
  const contactHexes = boardHexes(sizeOfGrid(grid)).filter(
    (hex) => targetIdsAtHex(hex, attacker, tokens).length > 0,
  );
  for (const projection of deriveCombatRangeHexes({
    attacker,
    hexes: contactHexes,
    grid,
    tokens,
    weapons: projectedWeapons,
    ...combatProjectionStateInputs(currentState),
    optionalRules,
    environmentalConditions,
  })) {
    for (const targetId of projection.validTargetUnitIds) {
      targetIds.add(targetId);
    }
  }

  return Array.from(targetIds);
}
