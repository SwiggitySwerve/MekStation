/**
 * Movement capability and represented tonnage projected from the facts an
 * adapted unit carries into play. This is the one owner: the engine's
 * session-start unit maps (InteractiveSession.setup) and the solo battle
 * board's roster both read it, so a view never derives these a second way.
 */
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

/** The movement facts an adapted unit carries; the capability copies them. */
export type IAdaptedMovementFacts = Pick<
  IMovementCapability,
  | 'walkMP'
  | 'landMP'
  | 'landedMP'
  | 'runMP'
  | 'jumpMP'
  | 'hardenedLegArmor'
  | 'movementMode'
  | 'movementHeatProfile'
  | 'movementTerrainProfile'
  | 'turnsAreFree'
  | 'pavementRoadBonusProfile'
  | 'unitHeight'
  | 'unitHeightProfile'
  | 'waterCapability'
  | 'standUpCapability'
  | 'infantryTraits'
>;

export interface IAdaptedUnitFacts extends IAdaptedMovementFacts {
  readonly id: string;
  /** Catalog tonnage, when the adapter had it. */
  readonly tonnage?: number;
}

interface IAdaptedUnitProjection {
  readonly movementByUnit: Map<string, IMovementCapability>;
  readonly tonnageByUnit: Map<string, number>;
}

export function toMovementCapability(
  adapted: IAdaptedMovementFacts,
): IMovementCapability {
  const capability: IMovementCapability = {
    walkMP: adapted.walkMP,
    runMP: adapted.runMP,
    jumpMP: adapted.jumpMP,
  };
  return {
    ...capability,
    ...(adapted.landMP !== undefined ? { landMP: adapted.landMP } : {}),
    ...(adapted.landedMP !== undefined ? { landedMP: adapted.landedMP } : {}),
    ...(adapted.hardenedLegArmor ? { hardenedLegArmor: true } : {}),
    ...(adapted.movementMode ? { movementMode: adapted.movementMode } : {}),
    ...(adapted.movementHeatProfile
      ? { movementHeatProfile: adapted.movementHeatProfile }
      : {}),
    ...(adapted.movementTerrainProfile
      ? { movementTerrainProfile: adapted.movementTerrainProfile }
      : {}),
    ...(adapted.turnsAreFree ? { turnsAreFree: true } : {}),
    ...(adapted.pavementRoadBonusProfile
      ? { pavementRoadBonusProfile: adapted.pavementRoadBonusProfile }
      : {}),
    ...(adapted.unitHeight !== undefined
      ? { unitHeight: adapted.unitHeight }
      : {}),
    ...(adapted.unitHeightProfile
      ? { unitHeightProfile: adapted.unitHeightProfile }
      : {}),
    ...(adapted.waterCapability
      ? { waterCapability: adapted.waterCapability }
      : {}),
    ...(adapted.standUpCapability
      ? { standUpCapability: adapted.standUpCapability }
      : {}),
    ...(adapted.infantryTraits
      ? { infantryTraits: adapted.infantryTraits }
      : {}),
  };
}

/** Catalog tonnage when it is usable; otherwise the Phase 1 65t stand-in
 * that missing and legacy fixtures still rely on. */
function representedTonnage(tonnage: number | undefined): number {
  return tonnage !== undefined && Number.isFinite(tonnage) && tonnage > 0
    ? tonnage
    : 65;
}

/** Each unit's movement capability and represented tonnage, keyed by id in
 * roster order. */
export function projectAdaptedUnits(
  units: readonly IAdaptedUnitFacts[],
): IAdaptedUnitProjection {
  const movementByUnit = new Map<string, IMovementCapability>();
  const tonnageByUnit = new Map<string, number>();
  for (const unit of units) {
    movementByUnit.set(unit.id, toMovementCapability(unit));
    tonnageByUnit.set(unit.id, representedTonnage(unit.tonnage));
  }
  return { movementByUnit, tonnageByUnit };
}
