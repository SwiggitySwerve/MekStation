export interface IStarmapTravelRules {
  readonly maxJumpDistanceLy: number;
  readonly maxJumpsPerTravelOrder: number;
  readonly baseTravelFeeCbills: number;
  readonly feePerJumpCbills: number;
  readonly feePerLightYearCbills: number;
}

export const DEFAULT_STARMAP_TRAVEL_RULES: IStarmapTravelRules = Object.freeze({
  maxJumpDistanceLy: 30,
  // The Clan homeworlds are 74 jumps from Terra.
  maxJumpsPerTravelOrder: 100,
  baseTravelFeeCbills: 5_000,
  feePerJumpCbills: 25_000,
  feePerLightYearCbills: 100,
});
