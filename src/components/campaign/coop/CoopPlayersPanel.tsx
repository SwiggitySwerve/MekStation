import React, { useEffect, useState } from 'react';

import type { CoopParticipant } from '@/lib/campaign/coop/coopParticipants';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, LoadingState } from '@/components/ui';
import {
  campaignEventFromMessage,
  getActiveCampaignSyncTransport,
  subscribeActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';
import { SourceIntentPrefix } from '@/types/campaign/SourceIntentIds';

import { RemovePlayerDialog } from './RemovePlayerDialog';
import { coopMemberName, useCoopParticipants } from './useCoopParticipants';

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

/** Ask the authority to remove a player; true once it acknowledged. */
function sendRemoval(
  matchId: string,
  campaignId: string,
  participantId: string,
): Promise<boolean> {
  const transport = getActiveCampaignSyncTransport(matchId);
  if (transport?.role !== 'host') return Promise.resolve(false);
  const intentId = `${SourceIntentPrefix.Removal}${participantId}-${Date.now().toString(36)}`;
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

/**
 * Whether this window is connected to the session, as far as it knows itself:
 * true once the session sends it campaign data, false once that connection
 * drops or closes, undefined while only the member list can tell. The list is
 * read before the page has joined and then every ten seconds, and not at all
 * while the server is out of reach, so on its own it can be wrong either way.
 */
function useWindowConnected(matchId: string): boolean | undefined {
  const [connected, setConnected] = useState<boolean>();
  useEffect(() => {
    let stops: ((() => void) | undefined)[] = [];
    const release = (): void => {
      stops.forEach((stop) => stop?.());
      stops = [];
    };
    const bind = (): void => {
      release();
      const transport = getActiveCampaignSyncTransport(matchId);
      if (transport?.role !== 'host') {
        setConnected((known) => (known === undefined ? known : false));
        return;
      }
      setConnected(undefined);
      stops = [
        // A heartbeat can come before the join is accepted; an event cannot.
        transport.onFrame((message) => {
          if (campaignEventFromMessage(message)) setConnected(true);
        }),
        // A rejoin that missed nothing is sent no event: the list tells then.
        transport.onReconnecting?.((retrying) =>
          setConnected(retrying ? false : undefined),
        ),
      ];
    };
    bind();
    const unsubscribe = subscribeActiveCampaignSyncTransport(matchId, bind);
    return () => {
      unsubscribe();
      release();
    };
  }, [matchId]);
  return connected;
}

function HostPlayers({
  matchId,
}: {
  readonly matchId: string;
}): React.ReactElement | null {
  const { list, refresh } = useCoopParticipants(matchId);
  const windowConnected = useWindowConnected(matchId);
  const ownId = readCoopCampaignToken(matchId)?.playerId;
  const [leaving, setLeaving] = useState<CoopParticipant | null>(null);

  // Without a sign-in the list is never read. With one, the panel keeps its
  // place beside Home Network until the list comes.
  if (!list)
    return ownId ? (
      <CampaignPanel
        title="Players"
        level={3}
        data-testid="coop-players"
        className="flex-1 basis-80"
      >
        <LoadingState inline message="Loading players…" />
      </CampaignPanel>
    ) : null;

  const remove = async (member: CoopParticipant): Promise<boolean> => {
    const removed = await sendRemoval(
      matchId,
      list.campaignId,
      member.participantId,
    );
    await refresh();
    return removed;
  };

  return (
    <CampaignPanel
      title="Players"
      level={3}
      data-testid="coop-players"
      className="flex-1 basis-80"
    >
      <ul className="space-y-2">
        {list.participants.map((member) => {
          const own = member.participantId === ownId;
          const connected =
            (own ? windowConnected : undefined) ?? member.connected;
          return (
            <CampaignRow
              key={member.participantId}
              level={4}
              inline
              title={
                own && member.displayName
                  ? `${member.displayName} (You)`
                  : coopMemberName(member)
              }
              facts={
                <>
                  {member.isGameMaster && (
                    <Badge variant="slate" size="sm">
                      Host
                    </Badge>
                  )}
                  <span>{connected ? 'Connected' : 'Not Connected'}</span>
                </>
              }
              actions={
                !member.isGameMaster && (
                  <Button variant="danger" onClick={() => setLeaving(member)}>
                    Remove Player
                  </Button>
                )
              }
            />
          );
        })}
      </ul>
      {leaving && (
        <RemovePlayerDialog
          playerName={coopMemberName(leaving)}
          onRemove={() => remove(leaving)}
          onClose={() => setLeaving(null)}
        />
      )}
    </CampaignPanel>
  );
}
