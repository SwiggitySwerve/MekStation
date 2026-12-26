import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { Money } from '@/types/campaign/Money';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import type { IRechargeStop } from './jumpGraph';
import type { IStarmapRouteLeg } from './starmapTravelRoute';
import type { IStarmapTravelRules } from './starmapTravelRules';

export type StarmapTravelPreviewStatus = 'ready' | 'blocked';

export interface IStarmapDeadlineWarning {
  readonly missionId: string;
  readonly missionName: string;
  readonly systemId: string;
  readonly deadlineDate: string;
  readonly arrivalDate: string;
  readonly daysLate: number;
}

/** An unfinished mission at a system the journey stops at. */
export interface IStarmapRouteContract {
  readonly missionId: string;
  readonly missionName: string;
  readonly systemName: string;
  /** The jump that ends there. */
  readonly jump: number;
  readonly isAtDestination: boolean;
}

export interface IStarmapProgressSummary {
  /** Units some repair work was done on. */
  readonly repairProgressUnits: number;
  readonly repairCompletedEvents: number;
  /** Units with a repair that waits for parts. */
  readonly repairBlockedUnits: number;
  readonly medicalSummary: string;
}

/** An estimate of a journey's time and cost. Nothing commits it. */
export interface IStarmapTravelPreview {
  readonly status: StarmapTravelPreviewStatus;
  readonly reasons: readonly string[];
  readonly rules: IStarmapTravelRules;
  readonly fromSystem: IStarSystem;
  readonly destinationSystem?: IStarSystem;
  /** From departure to arrival, both included; empty without a route. */
  readonly route: readonly IRechargeStop[];
  readonly routeLegs: readonly IStarmapRouteLeg[];
  /** In the order the journey reaches them. */
  readonly routeContracts: readonly IStarmapRouteContract[];
  readonly distanceLy: number;
  readonly jumpCount: number;
  readonly elapsedDays: number;
  readonly departureDate: string;
  readonly arrivalDate: string;
  /** What the company pays; an employer's share is already taken off. */
  readonly travelFees: Money;
  /** The JumpShips recharge on a command circuit. */
  readonly commandCircuit?: boolean;
  /** The share of the journey an employer there pays, 0 to 1. */
  readonly employerShare?: number;
  readonly dailyCosts: Money;
  readonly projectedFunds: Money;
  /** The least cash at the departure or the end of any day on the way. */
  readonly lowestFunds?: Money;
  readonly deadlineWarnings: readonly IStarmapDeadlineWarning[];
  /** Running contracts here that start over once the company is back. */
  readonly contractsLeft?: readonly string[];
  readonly progressSummary: IStarmapProgressSummary;
  readonly generatedEvents: readonly IDayEvent[];
  readonly generatedAt: string;
}
