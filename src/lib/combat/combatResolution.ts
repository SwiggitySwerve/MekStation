/**
 * Combat Resolution — Finalize Hook
 *
 * The gameplay page calls `finalize(session)` when a battle completes. It
 * derives the post-battle report and POSTs it to `/api/matches`.
 *
 * The function is intentionally indirection-light: derive once,
 * persist once. Errors are thrown to the caller — the gameplay page shows
 * a toast and does NOT block navigation to the victory screen.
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
    // Throw the API error so the caller can report the failed save.
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(
      body.error ?? `match log POST failed (status ${response.status})`,
    );
  }
  return report;
}
