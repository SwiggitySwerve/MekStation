import { createHash } from 'node:crypto';

import { playerLabel } from '@/lib/multiplayer/playerLabel';
import { GameStatus } from '@/types/gameplay/GameSessionInterfaces';
import { createPlayerDeviceChangedEvent } from '@/utils/gameplay/gameEvents/unitControl';

import type { IServerMatchHostIntentContext } from './ServerMatchHostIntent';

import { acceptedHead } from './CoopOpponentDriver';
import { decideCommandBatch } from './ServerMatchHostDecision';
import { commitJournalAuthorityCommand } from './ServerMatchHostJournalAuthority';
import { UNIT_CONTROL_INTENT_PREFIX } from './ServerMatchHostUnitControl';

export interface IDeviceChange {
  readonly alreadyBound: boolean;
  readonly commit: () => undefined;
}

/**
 * Inside the match queue, after the door has retired the old connection.
 * The seat stays put. Only its public name belongs in the history.
 */
export async function recordDeviceChange(
  ctx: IServerMatchHostIntentContext,
  playerId: string,
  move?: IDeviceChange,
): Promise<void> {
  const meta = await ctx.store.getMatchMeta(ctx.matchId);
  const occupant = meta.seats?.find(
    (seat) => seat.kind === 'human' && seat.occupant?.playerId === playerId,
  )?.occupant;
  if (
    !occupant ||
    meta.hostPlayerId === playerId ||
    meta.status !== 'active' ||
    ctx.closed ||
    ctx.rollbackBlockReason ||
    ctx.session.getSession().currentState.status !== GameStatus.Active
  ) {
    throw new Error('This seat is not available for a device change.');
  }
  // An already bound browser may have lost its pickup ticket. Rotate its
  // session without a second note, resuming any interrupted mirror first.
  if (move?.alreadyBound && !ctx.journalAuthority?.pendingCommandId) {
    move.commit();
    return;
  }
  // Same server-only namespace as unit control. A retry at the same head
  // can resume a committed receipt instead of appending the note twice.
  const digest = createHash('sha256')
    .update(JSON.stringify([ctx.matchId, ...acceptedHead(ctx), playerId]))
    .digest('hex');
  const result = await commitJournalAuthorityCommand(
    ctx,
    {
      playerId: 'server:device-change',
      intentId: `${UNIT_CONTROL_INTENT_PREFIX}device:${digest}`,
    },
    (deps) =>
      decideCommandBatch(
        ctx.session,
        (scratch) => {
          scratch.appendEvent(
            createPlayerDeviceChangedEvent(
              scratch.getSession(),
              playerLabel(occupant),
            ),
          );
        },
        deps,
      ),
    undefined,
    move?.commit,
  );
  if (
    result.recovery ||
    result.messages.some((message) => message.kind === 'Error')
  ) {
    throw new Error('The device change could not be recorded.');
  }
  // Resuming a receipt bypasses the fresh append transaction.
  if (move?.alreadyBound) move.commit();
}
