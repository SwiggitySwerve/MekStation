/**
 * A generic event produced by a day processor.
 *
 * Events are the primary communication mechanism between processors and
 * the UI. Each processor produces events describing what happened during
 * its processing phase.
 *
 * The `type` field is used for backward compatibility mapping to legacy
 * DayReport types (e.g., 'healing', 'contract_expired', 'daily_costs').
 */
export interface IDayEvent {
  /** Event type identifier (e.g., 'healing', 'contract_expired', 'daily_costs') */
  readonly type: string;
  /** Human-readable description of the event */
  readonly description: string;
  /** Severity level for UI display */
  readonly severity: 'info' | 'warning' | 'critical';
  /** Arbitrary event-specific data */
  readonly data?: Record<string, unknown>;
}
