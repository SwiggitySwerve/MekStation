import type { IRosterUnitProjection } from './RosterUnitProjection';

export type MissionReadinessReasonSeverity = 'blocker' | 'warning' | 'info';
export type MissionReadinessUnitStatus = 'eligible' | 'risky' | 'blocked';

export interface IMissionReadinessReason {
  readonly code: string;
  readonly message: string;
  readonly severity: MissionReadinessReasonSeverity;
  readonly subjectId?: string;
  readonly actionLabel?: string;
  readonly actionHref?: string;
}

export interface IUnitReadiness {
  readonly unit: IRosterUnitProjection;
  readonly readiness: IRosterUnitProjection['readiness'];
  readonly status: MissionReadinessUnitStatus;
  readonly reasons: readonly IMissionReadinessReason[];
  readonly repairTicketCount: number;
  readonly blockingRepairTicketCount: number;
}
