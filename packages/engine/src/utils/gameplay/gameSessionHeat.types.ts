import type {
  IEnvironmentalConditions,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import type { ITurnAttackLifecycle } from './attackResolutionLifecycle';
import type { coolantPodUse } from './coolantPods';
import type { D6Roller, DiceRoller } from './diceTypes';

export interface IResolveHeatPhaseOptions {
  readonly getEnvironmentHeatEffect?: (
    unitId: string,
    position: IHexCoordinate,
  ) => number;
  /** The board as it stands: water that cools, and fires the moves crossed. */
  readonly board?: IHexGrid;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly maxTechHeatScale?: boolean;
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
  readonly heatCriticalD6Roller: D6Roller;
  readonly maxTechCriticalLocationRoller: () => number;
}

export interface HeatSourceTotals {
  readonly heatFromMovement: number;
  /** The part of `heatFromMovement` that no declaration has added yet. */
  readonly heatFromStandingUp: number;
  readonly heatFromWeapons: number;
  readonly heatFromEngine: number;
  readonly heatFromStealthArmor: number;
  readonly heatFromEmpInterference: number;
  readonly heatFromShock: number;
  readonly heatFromFlawedCooling: number;
  readonly heatFromEnvironment: number;
  readonly heatFromOutside: number;
}

export interface HeatDissipationBreakdown {
  readonly baseDissipation: number;
  readonly waterBonus: number;
  readonly environmentalModifier: number;
  readonly heatGenerationReduction: number;
  /** The pod the unit spends this turn, if it does. */
  readonly podUse?: ReturnType<typeof coolantPodUse>;
  readonly totalDissipation: number;
}
