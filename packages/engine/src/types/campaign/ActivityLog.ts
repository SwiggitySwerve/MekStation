/**
 * Activity log entry shape.
 *
 * The log keeps the latest 200 entries, oldest dropped first, and the
 * dashboard's `<ActivityLogCard>` and the full-log page show it. Each
 * payload carries enough for a one-line summary without the campaign store.
 *
 * MekHQ's politics, skill and diplomacy categories are left out because
 * nothing here emits them. `game-master` is never in a local
 * log, so its tab shows only where there is such an entry.
 */

// =============================================================================
// Category enum
// =============================================================================

/**
 * Activity log category. Discriminant for the IActivityLogEntry union.
 * Each is a tab of the dashboard's <ActivityLogCard>.
 */
export type ActivityLogCategory =
  | 'battle'
  | 'personnel'
  | 'medical'
  | 'finances'
  | 'acquisitions'
  | 'technical'
  | 'travel'
  | 'game-master';

/**
 * Ordered list of all categories — useful for rendering tabs in a
 * stable order. Kept here (not in the card) so other surfaces (the
 * full log page, tests) share the same ordering.
 */
export const ACTIVITY_LOG_CATEGORIES: readonly ActivityLogCategory[] = [
  'battle',
  'personnel',
  'medical',
  'finances',
  'acquisitions',
  'technical',
  'travel',
  // Only a co-op guest's shared log has these: private acts of the game master.
  'game-master',
];

// =============================================================================
// Category payloads
// =============================================================================

/**
 * Battle outcome event payload. Emitted when a mission completes — win,
 * loss, draw — so the activity log carries a one-line summary the
 * dashboard can render without re-deriving from the mission history.
 */
export interface IBattleActivityPayload {
  readonly missionId: string;
  readonly missionName: string;
  readonly result: 'victory' | 'defeat' | 'draw';
  /** XP awarded to participating pilots, summed. */
  readonly xpAwarded?: number;
}

/** Personnel-side event — hire, fire, retire, desert, KIA, promote. */
export interface IPersonnelActivityPayload {
  readonly pilotId: string;
  readonly pilotName: string;
  readonly event:
    | 'hired'
    | 'fired'
    | 'retired'
    | 'deserted'
    | 'kia'
    | 'promoted';
}

/** Medical event — pilot enters or exits the medical bay. */
export interface IMedicalActivityPayload {
  readonly pilotId: string;
  readonly pilotName: string;
  readonly event: 'injured' | 'recovered';
  /** Days-to-recovery for an `injured` event; absent for `recovered`. */
  readonly daysToRecovery?: number;
}

/** Finances event — daily cost, loan payment, contract pay-in, etc. */
export interface IFinancesActivityPayload {
  readonly event:
    | 'daily-costs'
    | 'loan-payment'
    | 'contract-payout'
    | 'contract-signing-bonus'
    | 'contract-expiry'
    | 'spend'
    | 'income';
  /** Signed delta on the company balance. Negative = debit, positive = credit. */
  readonly amount: number;
  readonly currency: 'C-bills';
  /** Optional human-readable rationale shown alongside the amount. */
  readonly memo?: string;
}

/** Acquisitions event — part / supply order placed or delivered. */
export interface IAcquisitionsActivityPayload {
  readonly orderId: string;
  readonly event: 'placed' | 'delivered' | 'cancelled';
  readonly itemName: string;
  readonly quantity: number;
}

/** Technical event — maintenance check, repair completion, refit commit. */
export interface ITechnicalActivityPayload {
  readonly event:
    | 'maintenance-pass'
    | 'maintenance-fail'
    | 'repair-complete'
    | 'refit-commit'
    /** T1: enemy-unit combat states an earlier bug wrote were removed. */
    | 'legacy-combat-state-cleanup';
  readonly unitId: string;
  readonly unitName: string;
}

/**
 * Travel event — campaign force jumped between star systems.
 * Per `wire-starmap-into-campaign` (Wave 6.4): emitted by
 * `useCampaignStore.travelToSystem` when the player commits a jump.
 * The `fromSystemId` is the previous `campaign.currentSystemId` (or
 * `'terra'` when the field was unset — the legacy-campaign default).
 */
export interface ITravelActivityPayload {
  readonly event: 'jump';
  /** Star system the force left. */
  readonly fromSystemId: string;
  /** Star system the force arrived at. */
  readonly toSystemId: string;
  /** Display name of the destination — denormalized so the dashboard doesn't have to re-resolve the id. */
  readonly toSystemName: string;
}

// =============================================================================
// Discriminated union
// =============================================================================

/**
 * A day event with no payload of its own: the log keeps the event's own
 * description as the message.
 */
export interface IDayEventActivityPayload {
  readonly event: 'day-event';
  /** `IDayEvent.type` of the event. */
  readonly dayEventType: string;
  readonly severity: 'info' | 'warning' | 'critical';
}

/** Ids of what an entry is about, for links to it. */
export interface IActivityAbout {
  readonly pilotId?: string;
  readonly unitId?: string;
  readonly matchId?: string;
}

/**
 * Common fields on every IActivityLogEntry. Carried inline by each
 * union member so the discriminant `category` is at the top level
 * and `payload` is category-narrowed.
 */
interface IActivityLogEntryBase {
  /** Stable unique id for React keys + dedup (uuid-like). */
  readonly id: string;
  /** ISO8601 timestamp of when the entry was emitted (wall-clock). */
  readonly timestamp: string;
  /** Campaign day on which the event occurred (1-based). */
  readonly campaignDay: number;
  /** Campaign date of the event, as an ISO day; absent on older entries. */
  readonly campaignDate?: string;
  /** Human-readable one-line summary the dashboard renders. */
  readonly message: string;
  /** Campaign the entry belongs to; absent on entries saved without it. */
  readonly campaignId?: string;
  /**
   * Id of the entry that brought this one, where its writer knew it. The cause
   * may have been trimmed from the log since.
   */
  readonly causedBy?: string;
  /** The person, unit or battle the entry is about, where it is one. */
  readonly about?: IActivityAbout;
}

/** Per-category discriminated union member. */
export type IActivityLogEntry =
  | (IActivityLogEntryBase & {
      readonly category: 'battle';
      readonly payload: IBattleActivityPayload;
    })
  | (IActivityLogEntryBase & {
      readonly category: 'personnel';
      readonly payload: IPersonnelActivityPayload;
    })
  | (IActivityLogEntryBase & {
      readonly category: 'medical';
      readonly payload: IMedicalActivityPayload;
    })
  | (IActivityLogEntryBase & {
      readonly category: 'finances';
      readonly payload: IFinancesActivityPayload;
    })
  | (IActivityLogEntryBase & {
      readonly category: 'acquisitions';
      readonly payload: IAcquisitionsActivityPayload;
    })
  | (IActivityLogEntryBase & {
      readonly category: 'technical';
      readonly payload: ITechnicalActivityPayload;
    })
  | (IActivityLogEntryBase & {
      readonly category: 'travel';
      readonly payload: ITravelActivityPayload;
    })
  | (IActivityLogEntryBase & {
      readonly category: Exclude<ActivityLogCategory, 'travel'>;
      readonly payload: IDayEventActivityPayload;
    });

// =============================================================================
// Retention cap
// =============================================================================

/**
 * Maximum entries retained in the activity log slice (task 1.2). When
 * an `appendActivityLogEntry` call would push the size above this cap,
 * the slice drops the oldest entries (FIFO) until size <= cap. Bounded
 * retention is the only thing keeping the persisted log from growing
 * without bound across long campaigns.
 */
export const ACTIVITY_LOG_MAX_ENTRIES = 200;

// =============================================================================
// Type guards
// =============================================================================

/** True iff `value` looks like an IActivityLogEntry. Defensive; used at the persistence boundary. */
export function isActivityLogEntry(value: unknown): value is IActivityLogEntry {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<IActivityLogEntry>;
  return (
    typeof v.id === 'string' &&
    typeof v.timestamp === 'string' &&
    typeof v.campaignDay === 'number' &&
    typeof v.message === 'string' &&
    typeof v.category === 'string' &&
    ACTIVITY_LOG_CATEGORIES.includes(v.category as ActivityLogCategory) &&
    typeof v.payload === 'object' &&
    v.payload !== null
  );
}
