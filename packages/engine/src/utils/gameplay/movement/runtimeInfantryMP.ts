import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';

/**
 * The platoon's MP with its troopers' abilities: 1 each for those the
 * platoon's motion qualifies for, held down by field artillery (MegaMek
 * 48fcb2f64, ConvInfantry.java:1143-1160). Running keeps its margin.
 */
export function withInfantryAbilityMP(
  unit: Pick<IUnitGameState, 'abilities'>,
  capability: IMovementCapability,
): IMovementCapability {
  const traits = capability.infantryTraits;
  const gain = (traits?.abilityMP ?? []).filter((id) =>
    hasSPA(unit.abilities ?? [], id),
  ).length;
  if (gain === 0) return capability;
  const walkMP = Math.min(
    capability.walkMP + gain,
    traits?.maxWalkMP ?? Infinity,
  );
  return {
    ...capability,
    walkMP,
    runMP: capability.runMP + walkMP - capability.walkMP,
  };
}
