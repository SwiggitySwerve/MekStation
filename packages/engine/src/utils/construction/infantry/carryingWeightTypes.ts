import type { IUnitContract } from '@/types/contracts';
import type { IPlatoonComposition } from '@/types/unit/InfantryInterfaces';
import type { IInfantry } from '@/types/unit/PersonnelInterfaces';
import type { InfantryState } from '@/unit-editor/infantryState';

import type { IInfantryMountedInstallation } from './infantrySourceMounts';
import type { ILegacyInfantryEdits } from './legacyInfantryUpgrade';

/** Structural slice of `InfantryState` required to compute carrying weight. */
export type InfantryCarryingWeightStateInput = Pick<
  InfantryState,
  | 'techBase'
  | 'motionType'
  | 'infantryMotive'
  | 'specialization'
  | 'hasAntiMechTraining'
  | 'fieldGuns'
> & {
  readonly squadSize?: number;
  readonly numberOfSquads?: number;
  readonly platoonComposition?: IPlatoonComposition;
  readonly beastMount?: string;
  readonly motiveDeclaration?: string;
  readonly specializationMask?: number;
  readonly mountedInstallations?: readonly IInfantryMountedInstallation[];
  readonly techBaseMode?: InfantryState['techBaseMode'];
  readonly chassisTechBase?: InfantryState['chassisTechBase'];
  readonly umuMP?: number;
  readonly librarySource?: IUnitContract;
  readonly componentTechBases?: { readonly chassis?: string };
};

/** Structural slice of an infantry `IUnitContract` (catalog or saved custom). */
export interface InfantryCarryingWeightContractInput extends ILegacyInfantryEdits {
  readonly unitType?: string;
  readonly techBase?: string;
  readonly componentTechBases?: { readonly chassis?: string };
  readonly platoon?: {
    readonly squadSize?: number;
    readonly squadCount?: number;
  };
  readonly motionType?: string;
  readonly motiveType?: string;
  readonly beastMount?: string;
  readonly hasAntiMechTraining?: boolean;
  readonly fieldGuns?: ReadonlyArray<{
    readonly id?: string;
    readonly name?: string;
  }>;
  readonly smallUnitEditor?: unknown;
}

/** Structural slice of handler-layer `IInfantry` required to compute carrying weight. */
export type InfantryCarryingWeightUnitInput = Pick<
  IInfantry,
  | 'unitType'
  | 'techBase'
  | 'squadSize'
  | 'numberOfSquads'
  | 'motionType'
  | 'beastMount'
  | 'movement'
  | 'specialization'
  | 'hasAntiMechTraining'
  | 'fieldGuns'
  | 'constructionSource'
  | 'bvOffense'
  | 'nativePersonnelConstruction'
>;
