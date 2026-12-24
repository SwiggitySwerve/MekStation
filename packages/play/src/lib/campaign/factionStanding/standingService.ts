import {
  type IFactionStanding,
  type IRegardChangeEvent,
  FactionStandingLevel,
  REGARD_DELTAS,
  STANDING_LEVEL_THRESHOLDS,
  getStandingLevel,
} from '@/types/campaign/factionStanding/IFactionStanding';

const MIN_REGARD = STANDING_LEVEL_THRESHOLDS[FactionStandingLevel.LEVEL_0].min;
/**
 * The most regard a faction other than the company's own holds: the top of
 * Friendly (MekHQ FactionStandings.java:88-93,694-697 at e7adc2c). A campaign
 * here has no faction of its own, so every faction stops there.
 */
const MAX_REGARD = STANDING_LEVEL_THRESHOLDS[FactionStandingLevel.LEVEL_6].max;

/**
 * Adjusts a faction's regard by a delta amount, kept between Outlawed's floor
 * and Friendly's ceiling. Saved regard above the ceiling comes down to it at
 * this next change, whichever way the change goes (FactionStandings.java:697).
 *
 * @param standing The current standing
 * @param delta The regard change amount
 * @param reason The reason for the change
 * @param date The date of the change
 * @param regardMultiplier Optional multiplier to apply to delta (default 1)
 * @param contractId The contract behind the change, kept on the history entry
 * @returns Updated standing with new regard, level, and history entry
 */
export function adjustRegard(
  standing: IFactionStanding,
  delta: number,
  reason: string,
  date: Date,
  regardMultiplier: number = 1,
  contractId?: string,
): IFactionStanding {
  const previousRegard = standing.regard;
  const previousLevel = standing.level;

  const adjustedDelta = delta * regardMultiplier;
  const newRegard = Math.max(
    MIN_REGARD,
    Math.min(MAX_REGARD, previousRegard + adjustedDelta),
  );
  const newLevel = getStandingLevel(newRegard);

  // Create change event
  const changeEvent: IRegardChangeEvent = {
    date,
    delta: adjustedDelta,
    reason,
    previousRegard,
    newRegard,
    previousLevel,
    newLevel,
    ...(contractId === undefined ? {} : { contractId }),
  };

  // Return updated standing with new history
  return {
    ...standing,
    regard: newRegard,
    level: newLevel,
    lastChangeDate: date,
    history: [...standing.history, changeEvent],
  };
}

/**
 * Moves regard one yearly step toward zero, scaled by the regard multiplier
 * (MekHQ FactionStandings.java:1112-1147 at e7adc2c).
 */
export function processRegardDecay(
  standing: IFactionStanding,
  date: Date,
  regardMultiplier: number = 1,
): IFactionStanding {
  const { regard } = standing;
  const step = Math.min(
    Math.abs(regard),
    REGARD_DELTAS.YEARLY_DECAY * regardMultiplier,
  );
  if (step === 0) return standing;
  return adjustRegard(
    standing,
    -Math.sign(regard) * step,
    'Yearly decay',
    date,
  );
}

/**
 * Processes a contract outcome and adjusts faction standings.
 *
 * @param standings Map of faction standings
 * @param employerFactionId The employer faction
 * @param targetFactionId Optional target faction (if different from employer)
 * @param outcome The contract outcome
 * @param date The date of the contract
 * @param change Scale for both factions, and the contract the history records
 * @returns Updated standings map
 */
export function processContractOutcome(
  standings: Record<string, IFactionStanding>,
  employerFactionId: string,
  targetFactionId: string | undefined,
  outcome: 'success' | 'partial' | 'failure' | 'breach',
  date: Date,
  change: {
    readonly multiplier?: number;
    readonly contract?: { readonly id: string; readonly name: string };
  } = {},
): Record<string, IFactionStanding> {
  const updated = { ...standings };
  const { multiplier = 1, contract } = change;
  const reason = contract
    ? `Contract ${outcome}: ${contract.name}`
    : `Contract ${outcome}`;

  // Get delta for outcome
  const delta =
    outcome === 'success'
      ? REGARD_DELTAS.CONTRACT_SUCCESS
      : outcome === 'partial'
        ? REGARD_DELTAS.CONTRACT_PARTIAL
        : outcome === 'failure'
          ? REGARD_DELTAS.CONTRACT_FAILURE
          : REGARD_DELTAS.CONTRACT_BREACH;

  // Adjust employer standing
  const employerStanding =
    updated[employerFactionId] || createDefaultStanding(employerFactionId);
  updated[employerFactionId] = adjustRegard(
    employerStanding,
    delta,
    reason,
    date,
    multiplier,
    contract?.id,
  );

  // Adjust target standing if different from employer
  if (targetFactionId && targetFactionId !== employerFactionId) {
    const targetStanding =
      updated[targetFactionId] || createDefaultStanding(targetFactionId);
    // Target loses standing with reduced magnitude (0.5x)
    const targetDelta = delta * -0.5;
    updated[targetFactionId] = adjustRegard(
      targetStanding,
      targetDelta,
      `${reason} (opposing)`,
      date,
      multiplier,
      contract?.id,
    );
  }

  return updated;
}

/**
 * Creates a default neutral standing for a faction.
 *
 * @param factionId The faction ID
 * @returns A new neutral standing
 */
export function createDefaultStanding(factionId: string): IFactionStanding {
  return {
    factionId,
    regard: 0,
    level: FactionStandingLevel.LEVEL_4,
    accoladeLevel: 0,
    censureLevel: 0,
    history: [],
  };
}
