/**
 * Combat Resolution — Finalize Hook
 *
 * Per `add-victory-and-post-battle-summary` design D5 + spec delta
 * `combat-resolution`: single converge point for end-of-match flows.
 *
 *  - Tactical: `InteractiveSession.onCompleted(report → ...)` calls
 *    `finalize(session)` which derives the report and POSTs to
 *    `/api/matches`.
 *
 * The function is intentionally indirection-light: derive once,
 * persist once. Network errors are surfaced to the caller — the
 * gameplay page's hook converts them to a toast but does NOT block
 * navigation to the victory screen (per design risks section).
 */

import type { IGameSession } from '@/types/gameplay';

import {
  derivePostBattleReport,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

// =============================================================================
// Implementation
// =============================================================================

/**
 * Derive an `IPostBattleReport` from `session`, persist it
 * via POST `/api/matches`, and return the report.
 *
 * Spec scenarios:
 *  - "Tactical resolution returns IPostBattleReport"
 *  - "ACAR resolution returns IPostBattleReport"
 *  - "Tactical finalize persists by default"
 */
export async function finalize(
  session: IGameSession,
): Promise<IPostBattleReport> {
  const report = derivePostBattleReport(session);
  const response = await fetch('/api/matches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
  });
  if (!response.ok) {
    // Surface the API error to the caller; gameplay page renders a
    // toast but the in-memory report is still returned so the UI
    // can render the victory screen even if persistence failed.
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(
      body.error ?? `match log POST failed (status ${response.status})`,
    );
  }
  return report;
}
