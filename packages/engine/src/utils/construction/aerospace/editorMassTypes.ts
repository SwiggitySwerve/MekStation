/**
 * Shared types for the live-editor aerospace construction mass adapter.
 */

import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { EngineType } from '@/types/construction/EngineType';
import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type {
  AerospaceEngineType,
  ISmallCraftCrew,
} from '@/types/unit/AerospaceInterfaces';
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

/**
 * Optional source-only fallback facts for callers passing sparse states that
 * omit fields already modeled on `AerospaceState`. Typed live fields on
 * `AerospaceState` always win when present; fallback values are invalidated
 * immediately once matching editable fields diverge from baseline.
 */
export interface AerospaceEditorSourceOnlyFacts {
  readonly armorTypeCode?: number;
  readonly armorTechLevel?: number;
  readonly baselineArmorType?: ArmorTypeEnum;
  readonly armorTechRating?: number;
  readonly baseChassisFireConWeight?: number;
  readonly transporters?: readonly string[];
  readonly baselineCrew?: Pick<
    ISmallCraftCrew,
    'crew' | 'passengers' | 'marines'
  > | null;
  readonly baselineBayCount?: number;
  readonly lifeBoat?: number;
  readonly escapePod?: number;
  readonly originalBuildYear?: number;
  readonly designType?: 0 | 1;
  readonly vstol?: boolean;
  readonly quirks?: readonly string[];
  readonly clanEngine?: boolean;
  readonly baselineEngineType?: EngineType;
  readonly baselineAerospaceEngineType?: AerospaceEngineType;
}

export interface ProjectedAerospaceEditorDocument {
  readonly verifier: AerospaceEditorVerifier;
  readonly document?: IBlkDocument;
  readonly gaps: readonly AerospaceEditorMassGap[];
}

export interface AerospaceEditorMassOptions {
  readonly sourceOnly?: AerospaceEditorSourceOnlyFacts;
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
