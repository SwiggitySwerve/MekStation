/**
 * In-memory membership source for tests of the authorized viewer. Not a test
 * file.
 */
import type {
  IMembershipRecord,
  IMembershipSource,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

export class FakeMembershipSource implements IMembershipSource {
  public rows = new Map<string, IMembershipRecord>();

  /** Records a membership row and its session epoch. */
  public set(row: IMembershipRecord): void {
    this.rows.set(
      JSON.stringify([row.principalId, row.campaignSessionId]),
      row,
    );
  }

  /** Returns the row for the principal/session pair, or null. */
  async lookupMembership(
    principalId: string,
    campaignSessionId: string,
  ): Promise<IMembershipRecord | null> {
    return (
      this.rows.get(JSON.stringify([principalId, campaignSessionId])) ?? null
    );
  }
}
