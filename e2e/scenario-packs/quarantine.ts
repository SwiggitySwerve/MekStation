/**
 * Packs the Nightly re-capture skips. Both were written by hand: no supported
 * journey mints them, and the re-capture check reads their class as a combat
 * match log, which a co-op campaign is not. An exception lasts while
 * docs/OPEN-WORK.md names the pack.
 */
export interface IScenarioPackQuarantine {
  readonly packId: 'coop-host-review' | 'coop-guest-proposal';
  readonly reason: 'no sanctioned co-op generator/checkpoint contract';
}

/** The list whose entry for a pack keeps its quarantine alive. */
export const QUARANTINE_OPEN_WORK = 'docs/OPEN-WORK.md';

export const SCENARIO_PACK_QUARANTINES: readonly IScenarioPackQuarantine[] = [
  {
    packId: 'coop-host-review',
    reason: 'no sanctioned co-op generator/checkpoint contract',
  },
  {
    packId: 'coop-guest-proposal',
    reason: 'no sanctioned co-op generator/checkpoint contract',
  },
];

/** Called by both the nightly entry point and the guard test. */
export function validateScenarioPackQuarantines(
  quarantines: readonly IScenarioPackQuarantine[],
  openWork: string,
  registeredPackIds: readonly string[],
): void {
  const seen = new Set<string>();
  for (const quarantine of quarantines) {
    if (seen.has(quarantine.packId)) {
      throw new Error(`Duplicate quarantine for ${quarantine.packId}`);
    }
    seen.add(quarantine.packId);
    if (!registeredPackIds.includes(quarantine.packId)) {
      throw new Error(
        `Quarantine names unregistered pack ${quarantine.packId}`,
      );
    }
    if (!openWork.includes(`\`${quarantine.packId}\``)) {
      throw new Error(
        `Quarantine ${quarantine.packId} expired: ${QUARANTINE_OPEN_WORK} no longer names it; lift the quarantine and register its sanctioned generator/checkpoint contract`,
      );
    }
    if (!quarantine.reason.trim()) {
      throw new Error(`Quarantine ${quarantine.packId} requires a reason`);
    }
  }
}
