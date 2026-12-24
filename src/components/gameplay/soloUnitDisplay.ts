/** Presentation shared by active and completed solo battles.
 */
import type { IGameSession, IGameUnit, IUnitGameState } from '@/types/gameplay';

import { representativeUnitByRef } from '@/lib/campaign/wizard/representativeUnits';
import {
  structureForConstruction,
  sumLocationValues,
} from '@/types/gameplay/CombatLocationHelpers';
import { nameEchoesUnitIdentity } from '@/utils/gameplay/unitIdentityName';

export const panelClass =
  'border-border-theme bg-surface-base rounded-xl border p-4 shadow-sm';
export const cellClass = 'px-3 py-2';

type SoloUnitIdentity = Pick<IGameUnit, 'id' | 'name' | 'unitRef'> &
  Partial<Pick<IGameUnit, 'tonnage' | 'customUnitDefinition'>>;

/** The facts of a stock or own design that a unit's name is made of. */
export interface ISoloUnitDesign {
  readonly unitName: string;
  readonly tonnage: number | undefined;
}

export interface ISoloUnitPresentation {
  readonly name: string;
  readonly designName?: string;
  readonly tonnage: number | undefined;
}

/**
 * Solo session units are named after their pilots. A canonical unit whose
 * exact `unitRef` is a stock design takes that design's name, with the
 * pilot kept as the cue that tells two copies apart, and its mass. Recorded
 * opening mass wins, then the player's own adapted mass; any known mass that
 * disagrees with the design, or a custom construction, keeps the recorded
 * name. A name that only echoes the unit's identity is never shown.
 */
export function soloUnitPresentation(
  unit: SoloUnitIdentity,
  ownTonnage?: number,
  /** The design when the caller has already looked it up. */
  lookedUp?: ISoloUnitDesign,
): ISoloUnitPresentation {
  const known = unit.tonnage ?? ownTonnage;
  const design =
    lookedUp ??
    (unit.customUnitDefinition
      ? undefined
      : representativeUnitByRef(unit.unitRef));
  const consistent =
    design !== undefined &&
    [unit.tonnage, ownTonnage].every(
      (tonnage) => tonnage === undefined || tonnage === design.tonnage,
    );
  if (!design || !consistent) return { name: unit.name, tonnage: known };
  return {
    name: nameEchoesUnitIdentity(unit)
      ? design.unitName
      : `${design.unitName} (${unit.name})`,
    designName: design.unitName,
    tonnage: known ?? design.tonnage,
  };
}

/** @param playerTonnage the player's own adapted mass, keyed by their unit ids only. */
function soloUnitPresentations(
  { units }: Pick<IGameSession, 'units'>,
  playerTonnage: ReadonlyMap<string, number> = new Map(),
): Record<string, ISoloUnitPresentation> {
  return Object.fromEntries(
    units.map((unit) => [
      unit.id,
      soloUnitPresentation(unit, playerTonnage.get(unit.id)),
    ]),
  );
}

export function unitNames(
  session: Pick<IGameSession, 'units'>,
  playerTonnage?: ReadonlyMap<string, number>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(soloUnitPresentations(session, playerTonnage)).map(
      ([unitId, presentation]) => [unitId, presentation.name],
    ),
  );
}

/** Both the live inspector and the replay show the same physical pools. */
export function remainingStructure(
  unit: Pick<IUnitGameState, 'structure'>,
  opening: Pick<IGameUnit, 'structureByLocation'>,
): number {
  return sumLocationValues(
    structureForConstruction(unit.structure, opening.structureByLocation),
  );
}
