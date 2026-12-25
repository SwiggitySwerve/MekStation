/**
 * Refit Pipeline — order creation, validation gate, and hour advancement
 *
 * Pure functions, no IO. The pipeline owns the `IRefitOrder` lifecycle:
 *
 *   - `createRefitOrder` — build a `proposed` order with a fixed estimate
 *   - `advanceRefitOrder` — gate `proposed → in-progress` on construction
 *     validation (design D4); an invalid target keeps the order `proposed`
 *     and surfaces the validation errors
 *   - `applyRefitHours` — advance an `in-progress` order by a day's
 *     tech-hours, completing it when the hour budget is met (design D5)
 *
 * The construction-validation gate reuses the existing
 * `validateConstruction` from `construction-rules-core` — refit never
 * reimplements construction.
 *
 * @module lib/campaign/refit/refitPipeline
 */

import type { IRefitOrder, RefitClass } from '@/types/campaign/Refit';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { validateConstruction } from '@/utils/construction/constructionRules/validation';

import type { IRefitPart } from './refitParts';

import {
  partOrderRefusal,
  systemPartRefusal,
  type ISystemPart,
} from '../acquisition/orderableParts';

// =============================================================================
// Daily Tech-Hour Budget
// =============================================================================

/**
 * Default tech-hours a campaign's tech pool can dedicate to refit work in
 * one day.
 *
 * Per design D5 and the "tech-hour budget sharing" open question, refit
 * shares the campaign tech pool with repair work; the agreed default is
 * "repairs first, refits consume the remainder". This constant is the
 * per-day refit allowance — callers that have a live remainder pass it
 * explicitly to `applyRefitHours`.
 */
export const DEFAULT_DAILY_REFIT_HOURS = 8;

/** K6 active work blocks deployment; proposed orders only reserve admission. */
export function isActiveRefitOrder(
  order: Pick<IRefitOrder, 'status'>,
): boolean {
  return order.status === 'in-progress';
}

export function isOpenRefitOrder(order: Pick<IRefitOrder, 'status'>): boolean {
  return order.status === 'proposed' || isActiveRefitOrder(order);
}

/** Work was done on the unit, also when a failed roll set the hours back. */
export function hasRefitWorkStarted(
  order: Pick<IRefitOrder, 'hoursCompleted' | 'failedCheck'>,
): boolean {
  return order.hoursCompleted > 0 || order.failedCheck === true;
}

export function getOpenRefitOrders(
  orders: readonly IRefitOrder[],
): readonly IRefitOrder[] {
  return orders.filter(isOpenRefitOrder);
}

/** Old saves retain all orders; callers must not choose a winning target. */
export function getConflictingRefitUnitIds(
  orders: readonly IRefitOrder[],
): ReadonlySet<string> {
  const seen = new Set<string>();
  const conflicts = new Set<string>();
  for (const order of getOpenRefitOrders(orders)) {
    if (seen.has(order.unitId)) conflicts.add(order.unitId);
    seen.add(order.unitId);
  }
  return conflicts;
}

/**
 * Why a save cannot be taken: it opens a refit for a unit that already has
 * one. Duplicates the stored campaign holds stay savable, so that an old save
 * can be played on and its extra order cancelled.
 */
export function savedRefitRefusal(
  stored: readonly IRefitOrder[],
  incoming: readonly IRefitOrder[],
): string | undefined {
  const known = new Set(getOpenRefitOrders(stored).map(({ id }) => id));
  const conflicts = getConflictingRefitUnitIds(incoming);
  return getOpenRefitOrders(incoming).some(
    ({ id, unitId }) => conflicts.has(unitId) && !known.has(id),
  )
    ? 'A unit can have only one open refit. Cancel the extra order in the Mech Bay'
    : undefined;
}

/** Closes the order only; `campaignRefitActions.ts` returns its price. */
export function cancelRefitOrder(order: IRefitOrder): IRefitOrder {
  return isOpenRefitOrder(order) ? { ...order, status: 'cancelled' } : order;
}

// =============================================================================
// Parts To Buy
// =============================================================================

/**
 * Why the campaign cannot buy what a refit still needs, one sentence a part;
 * empty when it can. Follows MekHQ e7adc2c6f RefitPurchaseCheck.java:102-113.
 * `toBuy` is what stores do not hold. The refit bar, the editor's issue list
 * and the order all read this answer.
 */
export function refitPartLimits(
  campaign: Parameters<typeof systemPartRefusal>[0],
  toBuy: readonly Pick<IRefitPart, 'partId'>[],
  systems: readonly ISystemPart[],
): readonly string[] {
  // The catalog does not hold a system, so it says itself what it is.
  const asked = new Set(systems.map(({ partId }) => partId));
  const refusals = [
    ...systems.map((part) => systemPartRefusal(campaign, part)),
    ...toBuy
      .filter(
        ({ partId }) =>
          !asked.has(partId) && !partId.startsWith('internal-structure-'),
      )
      .map(({ partId }) => partOrderRefusal(campaign, partId)),
  ];
  return Array.from(new Set(refusals.flatMap((refusal) => refusal ?? [])));
}

// =============================================================================
// Order Creation
// =============================================================================

/**
 * Parameters for creating a refit order.
 */
export interface ICreateRefitOrderParams {
  /** Stable order id (caller-supplied for determinism / testability). */
  readonly id: string;
  /** The owned campaign unit being refit. */
  readonly unitId: string;
  /** The desired target configuration. */
  readonly targetConfiguration: MechBuildConfig;
  readonly refitClass: RefitClass;
  /** C-bills for the parts it fits, and whole hours of work (`refitWork.ts`). */
  readonly estimatedCost: number;
  readonly estimatedHours: number;
  /** Creation timestamp (ISO 8601). */
  readonly createdAt: string;
}

/**
 * Create a `proposed` refit order. Its class, cost and hours are fixed here and
 * do not change afterwards. The order starts at `proposed`; it
 * must pass `advanceRefitOrder` to begin consuming tech-hours.
 *
 * @param params - the order parameters
 * @returns a freshly created `proposed` refit order
 */
export function createRefitOrder(params: ICreateRefitOrderParams): IRefitOrder {
  return { ...params, hoursCompleted: 0, status: 'proposed' };
}

// =============================================================================
// Construction Validation Gate
// =============================================================================

/**
 * Result of attempting to advance a refit order from `proposed`.
 */
export interface IRefitAdvanceResult {
  /** The order after the advance attempt. */
  readonly order: IRefitOrder;
  /** True when the target passed validation and the order advanced. */
  readonly advanced: boolean;
  /** Construction-validation errors when the advance was blocked. */
  readonly errors: readonly string[];
}

/**
 * Attempt to advance a `proposed` refit order to `in-progress`.
 *
 * The advance is gated on the order's `targetConfiguration` passing the
 * existing `construction-rules-core` validation (design D4):
 *
 *   - a valid target → status becomes `in-progress`, `validationErrors`
 *     cleared
 *   - an invalid target → status stays `proposed`, `validationErrors`
 *     carries the construction-validation errors
 *
 * Advancing an order that is not `proposed` is a no-op — the order is
 * returned unchanged with `advanced: false`.
 *
 * @param order - the order to advance
 * @returns the advance result
 */
export function advanceRefitOrder(order: IRefitOrder): IRefitAdvanceResult {
  if (order.status !== 'proposed') {
    return { order, advanced: false, errors: [] };
  }

  const result = validateConstruction(order.targetConfiguration);

  if (!result.isValid) {
    return {
      order: {
        ...order,
        status: 'proposed',
        validationErrors: result.errors,
      },
      advanced: false,
      errors: result.errors,
    };
  }

  // Valid target — advance and clear any stale validation errors.
  const { validationErrors: _cleared, ...rest } = order;
  void _cleared;
  return {
    order: {
      ...rest,
      status: 'in-progress',
    },
    advanced: true,
    errors: [],
  };
}

// =============================================================================
// Hour Advancement
// =============================================================================

/**
 * Result of applying a day's tech-hours to a refit order.
 */
export interface IRefitHourResult {
  /** The order after the hours were applied. */
  readonly order: IRefitOrder;
  /** True when this application completed the refit. */
  readonly completed: boolean;
  /** Tech-hours actually consumed (never more than the remaining budget). */
  readonly hoursConsumed: number;
}

/**
 * Advance an `in-progress` refit order by a day's available tech-hours.
 *
 * `hoursCompleted` increases by `availableHours`, capped at
 * `estimatedHours`. When `hoursCompleted` reaches `estimatedHours` the
 * order status flips to `completed`. An order that is not `in-progress`
 * is returned unchanged.
 *
 * @param order - the order to advance
 * @param availableHours - tech-hours available for refit work this day
 * @returns the hour-application result
 */
export function applyRefitHours(
  order: IRefitOrder,
  availableHours: number,
): IRefitHourResult {
  if (!isActiveRefitOrder(order)) {
    return { order, completed: false, hoursConsumed: 0 };
  }

  const remaining = Math.max(0, order.estimatedHours - order.hoursCompleted);
  const hoursConsumed = Math.max(0, Math.min(availableHours, remaining));
  const nextHoursCompleted = order.hoursCompleted + hoursConsumed;
  const completed = nextHoursCompleted >= order.estimatedHours;

  return {
    order: {
      ...order,
      hoursCompleted: nextHoursCompleted,
      status: completed ? 'completed' : 'in-progress',
    },
    completed,
    hoursConsumed,
  };
}
