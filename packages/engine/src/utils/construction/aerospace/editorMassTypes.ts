/**
 * Shared types for the live-editor aerospace construction mass adapter.
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { AerospaceState } from '@/unit-editor/aerospaceState';

export type AerospaceEditorVerifier =
  | 'TestAero'
  | 'TestSmallCraft'
  | 'TestSupportVehicle';

export type AerospaceEditorMassGapCode =
  | 'missing-fws-structural-tech-rating'
  | 'missing-fws-engine-tech-rating'
  | 'missing-fws-bar-rating'
  | 'missing-fws-armor-tech-rating'
  | 'missing-fws-omni-fire-control'
  | 'missing-small-craft-quarters'
  | 'lossy-transport-bays'
  | 'unknown-mixed-chassis-tech-base'
  | 'incomplete-design-inputs';

export interface AerospaceEditorMassGap {
  readonly code: AerospaceEditorMassGapCode;
  readonly field: string;
  readonly message: string;
}

export type AerospaceEditorMassState = Pick<
  AerospaceState,
  | 'unitType'
  | 'aerospaceSubType'
  | 'isFixedWingSupport'
  | 'chassis'
  | 'model'
  | 'year'
  | 'tonnage'
  | 'techBase'
  | 'techBaseMode'
  | 'chassisTechBase'
  | 'motionType'
  | 'isOmni'
  | 'engineType'
  | 'aerospaceEngineType'
  | 'safeThrust'
  | 'fuelPoints'
  | 'structuralIntegrity'
  | 'cockpitType'
  | 'heatSinks'
  | 'doubleHeatSinks'
  | 'armorType'
  | 'smallCraftArmorType'
  | 'smallCraftArmorTechBase'
  | 'armorTypeByArc'
  | 'barRating'
  | 'usesBarArmor'
  | 'barMaterialRating'
  | 'structuralTechRating'
  | 'engineTechRating'
  | 'armorTechRating'
  | 'baseChassisFireConWeight'
  | 'omniPodHeatSinks'
  | 'vstol'
  | 'originalBuildYear'
  | 'designType'
  | 'armorAllocation'
  | 'crew'
  | 'bays'
  | 'transporters'
  | 'lifeBoats'
  | 'escapePods'
  | 'equipment'
> &
  Partial<Pick<AerospaceState, 'armorTonnage'>>;

export interface ProjectedAerospaceEditorDocument {
  readonly verifier: AerospaceEditorVerifier;
  readonly document?: IBlkDocument;
  readonly gaps: readonly AerospaceEditorMassGap[];
}

export interface AerospaceEditorMassAvailable {
  readonly available: true;
  readonly status: 'available';
  readonly verifier: AerospaceEditorVerifier;
  readonly terms: Readonly<Record<string, number>>;
  readonly exact: number;
  readonly used: number;
  readonly remaining: number;
  readonly document: IBlkDocument;
}

export interface AerospaceEditorMassUnavailable {
  readonly available: false;
  readonly status: 'incomplete' | 'unsupported';
  readonly verifier: AerospaceEditorVerifier;
  readonly reason: string;
  readonly gaps: readonly AerospaceEditorMassGap[];
  readonly unresolved?: readonly string[];
  readonly terms?: Readonly<Record<string, number>>;
  readonly document?: IBlkDocument;
}

export type AerospaceEditorMassResult =
  | AerospaceEditorMassAvailable
  | AerospaceEditorMassUnavailable;
