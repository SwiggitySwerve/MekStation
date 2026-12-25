/**
 * Moves a campaign unit to the design its finished refit was ordered with.
 * The saved design is what combat, repairs and the next refit read, so the
 * roster identity, the repair limits and the recorded damage change together.
 */
import type { IRefitOrder, IRefitTargetDesign } from '@/types/campaign/Refit';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { damagedPartsAfterRefit } from './refitDamagedParts';

export function refitDesignName(design: IRefitTargetDesign): string {
  return `${design.chassis} ${design.variant}`.trim();
}

/** The same roster unit, pilot and all, now naming the refit's design. */
function refittedRosterUnit(
  unit: IRosterUnitProjection,
  design: IRefitTargetDesign,
): IRosterUnitProjection {
  return {
    ...unit,
    unitRef: design.unitRef,
    unitSource: 'custom',
    sourceVersion: design.sourceVersion,
    unitName: refitDesignName(design),
    chassisVariant: design.variant,
  };
}

/**
 * The roster after the refits that finished between two states of the orders.
 * The same list when none did.
 */
export function rosterAfterRefits(
  units: IRosterUnitProjection[],
  before: readonly IRefitOrder[] | undefined,
  after: readonly IRefitOrder[] | undefined,
): IRosterUnitProjection[] {
  const alreadyDone = new Set(
    before
      ?.filter((order) => order.status === 'completed')
      .map((order) => order.id),
  );
  const designs = new Map<string, IRefitTargetDesign>();
  for (const { id, status, targetDesign, unitId } of after ?? [])
    if (status === 'completed' && targetDesign && !alreadyDone.has(id))
      designs.set(unitId, targetDesign);
  if (!units.some((unit) => designs.has(unit.unitId))) return units;
  return units.map((unit) => {
    const design = designs.get(unit.unitId);
    return design ? refittedRosterUnit(unit, design) : unit;
  });
}

/** What each place holds once the points it was missing are taken off. */
function lessMissing(
  current: Readonly<Record<string, number>>,
  before: Readonly<Record<string, number>> | undefined,
  after: Readonly<Record<string, number>>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(after).map(([key, max]) => {
      const held = current[key];
      if (held === undefined) return [key, max];
      const missing = Math.max(0, (before?.[key] ?? max) - held);
      // Something still standing is not destroyed by a lower maximum, and
      // nothing stands where the new maximum is none.
      return [key, Math.max(Math.min(held, max, 1), max - missing)];
    }),
  );
}

/**
 * A refit repairs nothing: points missing before it are still missing after,
 * and a damaged part it keeps stays damaged. Places only the new design has
 * start full; places and parts it dropped are forgotten.
 */
export function refittedCombatState(
  state: IUnitCombatState,
  before: IUnitMaxState | undefined,
  { limits: after, parts }: Pick<IRefitTargetDesign, 'limits' | 'parts'>,
): IUnitCombatState {
  return {
    ...state,
    destroyedComponents: damagedPartsAfterRefit(
      state.destroyedComponents,
      parts,
    ),
    currentArmorPerLocation: lessMissing(
      state.currentArmorPerLocation,
      before?.maxArmorPerLocation,
      after.maxArmorPerLocation,
    ),
    currentStructurePerLocation: lessMissing(
      state.currentStructurePerLocation,
      before?.maxStructurePerLocation,
      after.maxStructurePerLocation,
    ),
    ammoRemaining: lessMissing(
      state.ammoRemaining,
      before?.maxAmmoPerBin,
      after.maxAmmoPerBin,
    ),
  };
}
