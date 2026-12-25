import type {
  IEnvironmentalConditions,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import type { ITurnAttackLifecycle } from './attackResolutionLifecycle';
import type { CriticalSlotManifest } from './criticalHitResolution';
import type { D6Roller, DiceRoller } from './diceTypes';

export interface IResolveHeatPhaseOptions {
  readonly getWaterDepth?: (unitId: string, position: IHexCoordinate) => number;
  readonly getEnvironmentHeatEffect?: (
    unitId: string,
    position: IHexCoordinate,
  ) => number;
  /** The board as it stands, for the fires the turn's moves went through. */
  readonly board?: IHexGrid;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly maxTechHeatScale?: boolean;
  readonly criticalManifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly maxTechCriticalLocationRoller?: () => number;
}

export type HeatPhaseUnit = IGameSession['units'][number];
export type HeatPhaseUnitState = IGameSession['currentState']['units'][string];

export interface HeatPhaseUnitContext {
  readonly unitId: string;
  readonly unit: HeatPhaseUnit;
  readonly unitState: HeatPhaseUnitState;
  readonly turn: number;
  /** Shared by the phase. Standalone unit calculations can derive it from events. */
  readonly turnLifecycle?: ITurnAttackLifecycle;
  readonly hotDogTargetNumberModifier: number;
  readonly diceRoller: DiceRoller;
  readonly options?: IResolveHeatPhaseOptions;
}

export interface HeatCriticalContext {
  readonly enabled: boolean;
  readonly getOrSeedCriticalManifest: (unitId: string) => CriticalSlotManifest;
  readonly heatCriticalD6Roller: D6Roller;
  readonly maxTechCriticalLocationRoller: () => number;
}

export interface HeatSourceTotals {
  readonly heatFromMovement: number;
  readonly heatFromWeapons: number;
  readonly heatFromEngine: number;
  readonly heatFromStealthArmor: number;
  readonly heatFromEmpInterference: number;
  readonly heatFromFlawedCooling: number;
  readonly heatFromEnvironment: number;
  readonly heatFromOutside: number;
}

export interface HeatDissipationBreakdown {
  readonly baseDissipation: number;
  readonly waterBonus: number;
  readonly environmentalModifier: number;
  readonly heatGenerationReduction: number;
  readonly totalDissipation: number;
}
