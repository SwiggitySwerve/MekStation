/**
 * Acquisition System Types
 *
 * Defines the core types for the acquisition/procurement system:
 * - AvailabilityRating: 7-point scale (A-X) for part availability
 * - TN lookup tables: Target numbers for acquisition rolls
 * - Acquisition request/result interfaces
 * - Shopping list interface
 *
 * Based on MekHQ Procurement.java lines 226-270
 */

/**
 * Availability rating scale for parts (A=common, X=extremely rare)
 *
 * Used to determine Target Number for acquisition rolls.
 * Regular parts and consumables have different TNs for the same rating.
 */
export enum AvailabilityRating {
  A = 'A',
  B = 'B',
  C = 'C',
  D = 'D',
  E = 'E',
  F = 'F',
  X = 'X',
}

/**
 * Target Numbers for regular parts by availability rating
 *
 * Based on MekHQ Procurement.java.
 */
export const REGULAR_PART_TN: Record<AvailabilityRating, number> = {
  [AvailabilityRating.A]: 3,
  [AvailabilityRating.B]: 4,
  [AvailabilityRating.C]: 6,
  [AvailabilityRating.D]: 8,
  [AvailabilityRating.E]: 10,
  [AvailabilityRating.F]: 11,
  [AvailabilityRating.X]: 13,
};

/**
 * Target Numbers for consumable parts (ammo, etc.) by availability rating
 *
 * Consumables are easier to acquire than regular parts.
 * Based on MekHQ Procurement.java.
 */
export const CONSUMABLE_TN: Record<AvailabilityRating, number> = {
  [AvailabilityRating.A]: 2,
  [AvailabilityRating.B]: 3,
  [AvailabilityRating.C]: 4,
  [AvailabilityRating.D]: 6,
  [AvailabilityRating.E]: 8,
  [AvailabilityRating.F]: 10,
  [AvailabilityRating.X]: 13,
};

/**
 * Status of an acquisition request through its lifecycle
 */
export type AcquisitionStatus =
  | 'pending'
  | 'rolling'
  | 'in_transit'
  | 'delivered'
  | 'failed';

/**
 * A request to acquire a specific part
 *
 * Immutable record of a part acquisition request with all metadata needed
 * to track it through the acquisition process.
 */
export interface IAcquisitionRequest {
  /** Unique identifier for this request */
  readonly id: string;

  /** ID of the part being requested */
  readonly partId: string;

  /** Human-readable name of the part */
  readonly partName: string;

  /** Quantity requested */
  readonly quantity: number;

  /** Availability rating (A-X) */
  readonly availability: AvailabilityRating;

  /**
   * The part whose technology counts where `partId` does not say which it is:
   * the armor, structure, gyro or cockpit of the unit that needs it. Absent on
   * any other order and in older ones.
   */
  readonly ratedAs?: string;

  /**
   * How many one roll to find it gets, when it is sold in lots. Absent when the
   * part itself says so.
   */
  readonly unitsPerRoll?: number;

  /** Whether this is a consumable (ammo, etc.) vs regular part */
  readonly isConsumable: boolean;

  /** C-bills paid when it was ordered. Absent on orders that were free. */
  readonly price?: number;

  /**
   * Tons of the unit an actuator was ordered for. Absent on other parts and in
   * older orders.
   */
  readonly unitTonnage?: number;

  /** The refit that ordered it and takes it when it arrives. */
  readonly refitOrderId?: string;

  /**
   * That refit did not order it: it was on its way to stores, paid for by an
   * order of its own, and goes there after all when the refit is cancelled.
   */
  readonly takenOver?: true;

  /**
   * Each unit is rolled for. Absent on an order of an older save, where one
   * roll decides the whole order.
   */
  readonly rollPerItem?: boolean;

  /**
   * The campaign barred the part as extinct when this was ordered. Any other
   * order is looked for even if the part is barred later: it was paid for.
   */
  readonly barredWhenOrdered?: true;

  /** The order these units were found for, when they left it on their own. */
  readonly splitFrom?: string;

  /** Current status in acquisition lifecycle */
  readonly status: AcquisitionStatus;

  /** ISO date when acquisition roll succeeded (status changed to rolling) */
  readonly orderedDate?: string;

  /** ISO date when part arrives (status changed to delivered) */
  readonly deliveryDate?: string;

  /** Number of acquisition roll attempts made */
  readonly attempts: number;

  /** ISO date of last acquisition roll attempt (for cooldown tracking) */
  readonly lastAttemptDate?: string;
}

/**
 * Result of a single acquisition roll attempt
 *
 * Immutable record of the roll outcome, including the 2d6 result,
 * target number, margin of success/failure, and calculated transit time.
 */
export interface IAcquisitionResult {
  /** ID of the request this result is for */
  readonly requestId: string;

  /** Whether the roll succeeded (roll >= TN) */
  readonly success: boolean;

  /** 2d6 roll result */
  readonly roll: number;

  /** Target number to beat */
  readonly targetNumber: number;

  /** Margin of success/failure (roll - TN, negative if failed) */
  readonly margin: number;

  /** Applied modifiers (planetary, clan parts, reputation, etc.) */
  readonly modifiers: readonly { name: string; value: number }[];
}

/**
 * A shopping list of acquisition requests
 *
 * Immutable collection of parts to acquire.
 */
export interface IShoppingList {
  /** Array of acquisition requests */
  readonly items: readonly IAcquisitionRequest[];
}
