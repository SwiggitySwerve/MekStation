/**
 * Notices when a member of a match with hidden information is owed another
 * stream than the one they were last sent: at the launch, or with a new seat.
 * Frames only build on earlier frames of the same stream, so the new one is
 * then sent from its start.
 */
import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import {
  mintVerifiedPrincipal,
  type AuthorizedViewerResolver,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

import { fogAccess, type FogAccess } from './fogFrames';

export class FogStreamChanges {
  private readonly sent = new Map<string, FogAccess>();

  public constructor(
    private readonly matchId: string,
    private readonly store: Pick<IMatchStore, 'getMatchMeta'>,
    private readonly viewers: Pick<AuthorizedViewerResolver, 'resolve'>,
  ) {}

  /**
   * Whether `playerId` is owed another stream than last time, which is then
   * remembered. After a restart nobody knows what they were sent: that counts
   * as another one. False when their membership cannot be read; whoever sends
   * to them refuses for that reason itself.
   */
  public async changed(playerId: string): Promise<boolean> {
    let access: FogAccess;
    try {
      const meta = await this.store.getMatchMeta(this.matchId);
      if (meta.config?.fogOfWar !== true) return false;
      const principal = mintVerifiedPrincipal(playerId);
      const viewer = await this.viewers.resolve(principal, this.matchId);
      access = fogAccess(meta, viewer);
    } catch {
      return false;
    }
    const before = this.sent.get(playerId);
    this.sent.set(playerId, access);
    return before !== access;
  }

  /** The stream `playerId` was last sent since this host started. */
  public last(playerId: string): FogAccess | undefined {
    return this.sent.get(playerId);
  }
}
