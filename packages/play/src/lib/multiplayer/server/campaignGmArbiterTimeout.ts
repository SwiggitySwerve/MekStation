/**
 * Host-review proposal timeout: a proposal that times out commits nothing.
 * Two minutes is long enough for a GM to read a proposal and decide, and
 * short enough that a guest is not stuck if the host went AFK.
 */
export const PRODUCTION_PROPOSAL_TIMEOUT_MS = 120_000;
