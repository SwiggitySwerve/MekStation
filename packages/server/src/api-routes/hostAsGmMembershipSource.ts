/**
 * Gives the match host role `gm` for the routes that need it: the match head,
 * the private preview and the rewind preview and commit. A tactical host's
 * seat is otherwise `player`, as ordinary export and fog projection see it.
 */

import type {
  IMembershipRecord,
  IMembershipSource,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

export class HostAsGmMembershipSource implements IMembershipSource {
  public constructor(
    private readonly inner: IMembershipSource,
    private readonly hostPlayerId: string,
  ) {}

  public async lookupMembership(
    principalId: string,
    campaignSessionId: string,
  ): Promise<IMembershipRecord | null> {
    const row = await this.inner.lookupMembership(
      principalId,
      campaignSessionId,
    );
    if (row === null || principalId !== this.hostPlayerId) return row;
    return { ...row, role: 'gm' };
  }
}
