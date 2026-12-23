import type { IGameUnit } from '@/types/gameplay/GameSessionInterfaces';

import type { IGmPrivateMetadata } from './GmInterventionAuthorityTypes';

export interface IGmUnitReloadPilotSnapshot {
  readonly gunnery: number;
  readonly piloting: number;
  readonly pilotSpas?: readonly string[];
  readonly abilities?: readonly string[];
  readonly pilotToughness?: number;
  readonly edgePointsRemaining?: number;
  readonly neuralInterfaceActive?: boolean;
}

export interface IGmUnitReloadSourceSnapshot {
  readonly unit: IGameUnit;
  readonly pilot?: IGmUnitReloadPilotSnapshot;
  readonly armorLocations?: readonly string[];
  readonly structureLocations?: readonly string[];
  readonly ammoBinIds?: readonly string[];
  readonly movementProfileKey?: string;
}

export interface IGmUnitReloadManualResolution {
  readonly acceptedConflictCodes?: readonly string[];
  readonly notes?: string;
}

export interface IGmUnitReloadInterventionCommandPayload {
  readonly unitId: string;
  readonly unitRef?: string;
  readonly pilotRef?: string;
  readonly sourceUnitsByRef: Readonly<
    Record<string, IGmUnitReloadSourceSnapshot>
  >;
  readonly pilotsByRef?: Readonly<Record<string, IGmUnitReloadPilotSnapshot>>;
  readonly manualResolution?: IGmUnitReloadManualResolution;
  readonly privateMetadata: IGmPrivateMetadata;
  readonly publicSummary?: string;
  readonly visibleToPlayerIds?: readonly string[];
}
