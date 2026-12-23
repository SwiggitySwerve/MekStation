/**
 * The hand-off between the fast-forward day-loop driver
 * (`fastForwardCampaign`) and the runner that fights a bridged battle.
 */

import type { IExpectedBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';

/** Minimal identity of a newly bridged scenario, handed to the combat runner. */
export interface FastForwardBridgedScenarioHandoff {
  readonly scenarioId: string;
  readonly contractId: string;
  readonly encounterId: string;
  /** The run-wide head, when the gate is on (umbrella 10.3). */
  readonly expectedHead?: IExpectedBranchHead;
}

/** What a battle runner reports back once a bridged scenario has been fought. */
export interface FastForwardBattleRunResult {
  readonly matchId: string;
  /** Whatever seed value the runner derived — recorded, never re-derived here. */
  readonly seed: string | number;
}

/**
 * Injected combat-runner hand-off (group 3 stub point, task 2.1c). Returns
 * `null` to skip a bridged scenario without recording a battle (e.g. a
 * `Draft`-status encounter with no resolvable force — left to the runner's
 * judgment per design Open Questions).
 */
export type FastForwardBattleRunner = (
  handoff: FastForwardBridgedScenarioHandoff,
) =>
  | FastForwardBattleRunResult
  | null
  | Promise<FastForwardBattleRunResult | null>;
