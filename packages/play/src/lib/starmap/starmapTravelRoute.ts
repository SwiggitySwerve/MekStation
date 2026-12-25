import { Money } from '@/types/campaign/Money';
import { itemAt } from '@/utils/indexed';

import type { IRechargeStop } from './jumpGraph';
import type { IStarmapTravelRules } from './starmapTravelRules';

export interface IStarmapRouteLeg {
  readonly index: number;
  readonly fromLabel: string;
  readonly toLabel: string;
  readonly distanceLy: number;
  /** The wait where the jump ends; absent at the destination. */
  readonly rechargeHours?: number;
  readonly hasRechargeStation?: boolean;
}

/**
 * The ledger id of a travel fee. Departure writes the transaction under it and
 * the command log points at it. Saved ledgers hold this format.
 */
export function travelTransactionId(
  campaignId: string,
  generatedAt: string,
  destinationSystemId: string,
): string {
  return `tx-travel-${campaignId}-${generatedAt}-${destinationSystemId}`;
}

/** One leg for each jump between the stops of `route`. */
export function buildStarmapRouteLegs(
  route: readonly IRechargeStop[],
): readonly IStarmapRouteLeg[] {
  return route.slice(1).map((to, index) => {
    const from = itemAt(route, index);
    return {
      index: index + 1,
      fromLabel: from.name,
      toLabel: to.name,
      distanceLy: Math.hypot(
        to.position.x - from.position.x,
        to.position.y - from.position.y,
      ),
      ...(index < route.length - 2
        ? {
            rechargeHours: to.rechargeHours,
            hasRechargeStation: to.hasRechargeStation,
          }
        : {}),
    };
  });
}

export function calculateTravelFee(
  distanceLy: number,
  jumpCount: number,
  rules: IStarmapTravelRules,
): Money {
  return new Money(
    rules.baseTravelFeeCbills +
      rules.feePerJumpCbills * jumpCount +
      rules.feePerLightYearCbills * distanceLy,
  );
}
