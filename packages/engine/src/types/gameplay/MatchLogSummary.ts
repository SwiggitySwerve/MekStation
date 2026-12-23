/**
 * Lightweight match-log row returned by `GET /api/matches`. Excludes the
 * heavy `payload` blob so list views stay fast.
 */
export interface MatchLogSummary {
  readonly id: string;
  readonly version: number;
  readonly winner: string;
  readonly reason: string;
  readonly turnCount: number;
  readonly createdAt: number;
}
