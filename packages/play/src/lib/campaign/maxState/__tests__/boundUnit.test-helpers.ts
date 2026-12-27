import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';

import {
  designFacts,
  reconcileAssignedUnitMaxStates,
  unitMaxStateFromAdapted,
} from '../unitMaxStateResolver';

/** Unit `u1` bound to the canonical design in `file`, and its fresh limits. */
export function boundUnit(file: unknown) {
  const design = file as IFullUnit;
  const unit = {
    unitId: 'u1',
    unitRef: design.id,
    unitSource: 'canonical' as const,
  };
  const copy = {
    kind: 'bound' as const,
    unitSource: 'canonical' as const,
    digest: 'd'.repeat(64),
    design,
  };
  const fresh = unitMaxStateFromAdapted(
    'u1',
    adaptUnitFromData(design),
    designFacts(design),
  );
  const load = async (saved: IUnitMaxState) =>
    (
      await reconcileAssignedUnitMaxStates(
        [unit],
        { u1: saved },
        async () => copy,
      )
    ).get('u1');
  return { design, unit, copy, fresh, load };
}
