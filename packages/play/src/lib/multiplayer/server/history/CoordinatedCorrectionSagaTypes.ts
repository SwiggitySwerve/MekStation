/**
 * The saved state of one coordinated outcome correction, as the campaign
 * progression gate reads it. The server owns the table and every write.
 */

export const COORDINATED_CORRECTION_SAGA_STATES = [
  'source-recorded',
  'manifest-sealed',
  'target-pending',
  'completed',
  'blocked',
] as const;

export type CoordinatedCorrectionSagaState =
  (typeof COORDINATED_CORRECTION_SAGA_STATES)[number];

export interface ICoordinatedCorrectionSagaKey {
  readonly matchId: string;
  readonly outcomeId: string;
  readonly outcomeVersion: number;
}

export interface ICoordinatedCorrectionSaga {
  readonly matchId: string;
  readonly outcomeId: string;
  readonly outcomeVersion: number;
  readonly targetRevision: number;
  readonly state: CoordinatedCorrectionSagaState;
  readonly blockedReason: string | null;
  readonly sourceRecordedAt: string;
  readonly manifestSealedAt: string | null;
  readonly targetRecordedAt: string | null;
  readonly updatedAt: string;
  /**
   * Campaign-stream candidate minted by 17.2-b. Null until the target
   * half persists it. The id is random, so it must live on the saga
   * row before any journal write or a retry would mint a second branch.
   */
  readonly candidateBranchId: string | null;
}
