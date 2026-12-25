import type {
  GameSide,
  IGameSession,
  IGameUnit,
  IHex,
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
} from '@/types/gameplay';
import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';

import { coordToKey } from '@/utils/gameplay/hexMath';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';

import type { IFoggedContact } from './fogVisibility';

export interface SelectedUnitModel {
  readonly selectedUnit: IUnitGameState | null;
  readonly selectedUnitMapHex: IHex | null;
  readonly selectedUnitInfo: {
    readonly name: string;
    readonly side: GameSide;
  } | null;
  readonly selectedUnitFromSession: IGameUnit | null;
  /**
   * Set when fog hides the selected unit from the viewer. The unit stays
   * selected for inspection, but `selectedUnit` and `selectedUnitMapHex`
   * are null, so no panel can read its live state or live hex.
   */
  readonly selectedUnitFogContact: IFoggedContact | null;
}

export function buildSelectedUnitModel({
  currentState,
  selectedUnitId,
  unitInfoLookup,
  units,
  combatGrid,
  selectedUnitFogContact,
}: {
  readonly currentState: IGameSession['currentState'];
  readonly selectedUnitId: string | null;
  readonly unitInfoLookup: Record<
    string,
    { readonly name: string; readonly side: GameSide }
  >;
  readonly units: IGameSession['units'];
  readonly combatGrid: IHexGrid | null;
  readonly selectedUnitFogContact: IFoggedContact | null;
}): SelectedUnitModel {
  const selectedUnit =
    selectedUnitId && !selectedUnitFogContact
      ? currentState.units[selectedUnitId]
      : null;
  const selectedUnitMapHex =
    combatGrid && selectedUnit
      ? (combatGrid.hexes.get(coordToKey(selectedUnit.position)) ?? null)
      : null;

  return {
    selectedUnit,
    selectedUnitMapHex,
    selectedUnitInfo: selectedUnitId ? unitInfoLookup[selectedUnitId] : null,
    selectedUnitFromSession: selectedUnitId
      ? (units.find((unit) => unit.id === selectedUnitId) ?? null)
      : null,
    selectedUnitFogContact,
  };
}

export function resolveSelectedMovementCapability({
  interactiveSession,
  selectedUnit,
  selectedUnitId,
}: {
  readonly interactiveSession: IGameplaySessionPort | undefined;
  readonly selectedUnit: IUnitGameState | null;
  readonly selectedUnitId: string | null;
}): IMovementCapability | null {
  if (!interactiveSession || !selectedUnitId) return null;
  const capability = interactiveSession.getMovementCapability(selectedUnitId);
  if (!capability || !selectedUnit) return capability;
  return (
    resolveRuntimeMovementCapability(selectedUnit, capability) ?? capability
  );
}

export function resolveSelectedStandUpImpossibleReason({
  selectedUnit,
  selectedUnitFromSession,
  movementCapability,
  optionalRules,
}: {
  readonly selectedUnit: IUnitGameState | null;
  readonly selectedUnitFromSession: IGameUnit | null;
  readonly movementCapability?: IMovementCapability | null;
  readonly optionalRules?: readonly string[];
}): string | undefined {
  if (!selectedUnit?.prone) return undefined;
  return projectStandUpPsr({
    unitState: selectedUnit,
    unitPiloting: selectedUnitFromSession?.piloting ?? selectedUnit.piloting,
    movementCapability: movementCapability ?? undefined,
    optionalRules,
    unitType: selectedUnitFromSession?.unitType,
    // The ground makes no stand impossible.
    grid: undefined,
  }).impossibleReason;
}

/** What each unit weighs in the session's melee, where the session tells. */
export function unitTonnages(
  source: IGameplaySessionPort | undefined,
  units: IGameSession['units'],
): ReadonlyMap<string, number> | undefined {
  if (!source?.getUnitTonnage) return undefined;
  const tonnages = new Map<string, number>();
  for (const { id } of units) {
    const tons = source.getUnitTonnage(id);
    if (tons !== undefined) tonnages.set(id, tons);
  }
  return tonnages;
}
