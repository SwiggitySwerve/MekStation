/**
 * The one definition of "the same campaign head", for the server's stale
 * checks and the browser's held reviews alike. It has only type imports and
 * the pure branch-head comparison, so a client component can import it
 * without reaching SQLite.
 *
 * A snapshot head matches only a snapshot at the same version. A branch head
 * matches only a branch head on the same branch, revision and generation.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type { SoloHead } from '@/types/campaign/SoloCampaign';

import { evaluateExpectedBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';

export function sameCampaignHead(
  actual: SoloHead,
  expected: SoloHead,
): boolean {
  return actual.kind === 'snapshot'
    ? expected.kind === 'snapshot' && actual.version === expected.version
    : expected.kind === 'head' &&
        evaluateExpectedBranchHead(actual, expected, null).kind === 'current';
}
