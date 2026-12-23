import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui';
import { DialogTemplate } from '@/components/ui/DialogTemplate';
import { getActiveCampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  coopParticipantsSchema,
  type CoopParticipant,
  type CoopParticipants,
} from '@/lib/campaign/coop/coopParticipants';
import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

/** How often the list is read again, so joins and drops show up. */
const REFRESH_MS = 10_000;
/** How long a removal may go unanswered before it is reported as failed. */
const REMOVAL_TIMEOUT_MS = 30_000;

/** The host's list of who is in the co-op session; nothing for anyone else. */
export function CoopPlayersPanel({
  coopSession,
}: {
  readonly coopSession?: ICoopSession;
}): React.ReactElement | null {
  const matchId =
    coopSession?.mode === 'host' ? getCoopMatchId(coopSession) : undefined;
  return matchId ? <HostPlayers key={matchId} matchId={matchId} /> : null;
}

function memberName(member: CoopParticipant): string {
  if (member.displayName) return member.displayName;
  return member.isGameMaster
    ? 'You'
    : `Player ${member.participantId.slice(0, 8)}`;
}

/** Ask the authority to remove a player; true once it acknowledged. */
function sendRemoval(
  matchId: string,
  campaignId: string,
  participantId: string,
): Promise<boolean> {
  const transport = getActiveCampaignSyncTransport(matchId);
  if (transport?.role !== 'host') return Promise.resolve(false);
  const intentId = `remove-participant-${participantId}-${Date.now().toString(36)}`;
  return new Promise((resolve) => {
    const stops: (() => void)[] = [];
    const answer = (removed: boolean): void => {
      stops.forEach((stop) => stop());
      resolve(removed);
    };
    const timer = setTimeout(() => answer(false), REMOVAL_TIMEOUT_MS);
    stops.push(
      () => clearTimeout(timer),
      transport.onFrame((message) => {
        if (message.kind !== 'IntentAck' && message.kind !== 'Error') return;
        if (message.intentId === intentId) {
          answer(message.kind === 'IntentAck');
        }
      }),
      transport.onError(() => answer(false)),
    );
    try {
      transport.sendHostIntent({
        kind: 'RemoveParticipant',
        campaignId,
        intentId,
        payload: { participantId },
      });
    } catch {
      answer(false);
    }
  });
}

function HostPlayers({
  matchId,
}: {
  readonly matchId: string;
}): React.ReactElement | null {
  const [list, setList] = useState<CoopParticipants | null>(null);
  const [leaving, setLeaving] = useState<CoopParticipant | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // A failed read keeps the last list; the next one tries again.
  const refresh = useCallback(async (): Promise<void> => {
    const token = readCoopCampaignToken(matchId);
    if (!token) return;
    try {
      const response = await fetch(
        `/api/multiplayer/matches/${encodeURIComponent(matchId)}/participants`,
        { headers: { Authorization: `Bearer ${token.wireToken}` } },
      );
      if (!response.ok) return;
      const parsed = coopParticipantsSchema.safeParse(await response.json());
      if (parsed.success) setList(parsed.data);
    } catch {
      return;
    }
  }, [matchId]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  if (!list) return null;

  const close = (): void => {
    setLeaving(null);
    setFailed(false);
  };
  const remove = async (member: CoopParticipant): Promise<void> => {
    setBusy(true);
    setFailed(false);
    const removed = await sendRemoval(
      matchId,
      list.campaignId,
      member.participantId,
    );
    await refresh();
    setBusy(false);
    if (removed) close();
    else setFailed(true);
  };

  return (
    <section
      aria-labelledby="coop-players-heading"
      data-testid="coop-players"
      className="mb-6 w-full max-w-md"
    >
      <h2
        id="coop-players-heading"
        className="text-text-theme-primary mb-2 text-lg font-medium"
      >
        Players
      </h2>
      <ul className="border-border-theme divide-border-theme divide-y rounded-lg border">
        {list.participants.map((member) => (
          <li
            key={member.participantId}
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
          >
            <div className="min-w-0">
              <p className="text-text-theme-primary text-sm break-words">
                {memberName(member)}
              </p>
              <p className="text-text-theme-secondary text-xs">
                {member.isGameMaster && <span>Game Master · </span>}
                <span>{member.connected ? 'Connected' : 'Not Connected'}</span>
              </p>
            </div>
            {!member.isGameMaster && (
              <Button variant="secondary" onClick={() => setLeaving(member)}>
                Remove Player
              </Button>
            )}
          </li>
        ))}
      </ul>
      {leaving && (
        <DialogTemplate
          isOpen
          onClose={close}
          preventClose={busy}
          title="Remove Player?"
          footer={
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="secondary" onClick={close} disabled={busy}>
                Keep Player
              </Button>
              <Button
                variant="danger"
                onClick={() => void remove(leaving)}
                disabled={busy}
              >
                {busy ? 'Removing...' : 'Remove Player'}
              </Button>
            </div>
          }
        >
          <p className="text-text-theme-secondary text-sm">
            {memberName(leaving)} stops receiving this campaign and is
            disconnected from any battle being fought. They cannot rejoin this
            session, even with the room code. To let them back in, end the
            session, host it again and send them the new room code.
          </p>
          {failed && (
            <p
              role="alert"
              className="mt-3 rounded border border-rose-700 bg-rose-900/30 px-3 py-2 text-sm text-rose-200"
            >
              The player could not be removed. Check the session connection and
              try again.
            </p>
          )}
        </DialogTemplate>
      )}
    </section>
  );
}
