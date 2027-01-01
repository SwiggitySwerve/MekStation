/**
 * Notices when a member of a match with hidden information is owed another
 * stream than the one they were last sent: at the launch, or with a new seat.
 * Frames only build on earlier frames of the same stream, so the new one is
 * then sent from its start.
 */
import {
  AuthorizedViewerError,
  mintVerifiedPrincipal,
  type AuthorizedViewerResolver,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import {
  isMatchNotFound,
  type IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';

import { fogAccess, type FogAccess } from './fogFrames';

/** What somebody was last sent; `unread` when that could not be told. */
export type SentStream = FogAccess | 'unread';

export class FogStreamChanges {
  private readonly sent = new Map<string, SentStream>();

  public constructor(
    private readonly matchId: string,
    private readonly store: Pick<IMatchStore, 'getMatchMeta'>,
    private readonly viewers: Pick<AuthorizedViewerResolver, 'resolve'>,
  ) {}

  /**
   * Whether `playerId` is owed another stream than last time, which is then
   * remembered. After a restart nobody knows what they were sent: that counts
   * as another one, and so does a failed read, until one succeeds: a whole
   * stream too many does no harm, frames on top of another one do. The read
   * error is thrown for somebody who was sent none since the start. False for
   * who is no member; whoever sends to them refuses for that reason itself.
   */
  public async changed(playerId: string): Promise<boolean> {
    const before = this.sent.get(playerId);
    let access: SentStream;
    try {
      const meta = await this.store.getMatchMeta(this.matchId);
      if (meta.config?.fogOfWar !== true) return false;
      const principal = mintVerifiedPrincipal(playerId);
      const viewer = await this.viewers.resolve(principal, this.matchId);
      access = fogAccess(meta, viewer);
    } catch (error) {
      if (error instanceof AuthorizedViewerError || isMatchNotFound(error))
        return false;
      if (before === undefined) throw error;
      access = 'unread';
    }
    this.sent.set(playerId, access);
    return access === 'unread' || before !== access;
  }

  /** The stream `playerId` was last sent since this host started. */
  public last(playerId: string): SentStream | undefined {
    return this.sent.get(playerId);
  }
}
