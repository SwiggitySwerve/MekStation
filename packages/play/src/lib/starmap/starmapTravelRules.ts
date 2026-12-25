export interface IStarmapTravelRules {
  readonly maxJumpDistanceLy: number;
  readonly maxJumpsPerTravelOrder: number;
  readonly baseTravelFeeCbills: number;
  readonly feePerJumpCbills: number;
  readonly feePerLightYearCbills: number;
  readonly routeAssumptions: readonly string[];
}

export const DEFAULT_STARMAP_TRAVEL_RULES: IStarmapTravelRules = Object.freeze({
  maxJumpDistanceLy: 30,
  // The Clan homeworlds are 74 jumps from Terra.
  maxJumpsPerTravelOrder: 100,
  baseTravelFeeCbills: 5_000,
  feePerJumpCbills: 25_000,
  feePerLightYearCbills: 100,
  routeAssumptions: Object.freeze([
    'Each K-F jump is capped at 30 light-years.',
    'The route is the quickest one the company may take: the fewest recharge hours, then the fewest jumps and the shortest way.',
    'The JumpShip recharges at each stop between start and end by its star, at most 176 hours at a recharge station and 10 on a command circuit.',
    'Travel time is the way out to the jump point, those waits and the way in at the destination, rounded up to whole days.',
    'Travel fees are charged before daily upkeep and repair progress are projected.',
  ]),
});
