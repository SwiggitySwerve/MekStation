import { useEffect, useState } from 'react';

import { Button, Notice } from '@/components/ui';
import {
  endedRoomRefusal,
  sameHostedRoom,
} from '@/lib/campaign/coop/coopParticipants';
import { isLifecycleRefusalCode } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { whileOpen } from '@/stores/campaign/campaignVisit';
import { leaveEndedCoopSession } from '@/stores/campaign/coopSessionActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

interface IAdoptionProblem {
  readonly title?: string;
  readonly message: string;
  readonly tone: 'error' | 'warning';
  readonly blocked?: boolean;
}

/** Under the facts, as wide as the card: its arrow is on the title's line. */
const NOTICE_PLACE = 'mt-3 -mr-4';

/** Keep the result beside the campaign, even if the refreshed list reorders it. */
export function CampaignAdoptionNotice({
  id,
  offered,
  listed,
  checking,
  onSettled,
}: {
  readonly id: string;
  readonly offered: boolean;
  readonly listed: boolean;
  readonly checking: boolean;
  readonly onSettled: () => void;
}): React.ReactElement | null {
  const store = useCampaignStore();
  const [adopting, setAdopting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  // The server took this copy, not just some copy of the same campaign.
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<IAdoptionProblem | null>(null);
  const busy = adopting || (attempted && checking);

  // The list can be the first page after a reload. A server record missing
  // here is no longer backing the browser copy, even before a dashboard GET.
  useEffect(() => {
    if (!offered) return;
    const current = store.getState();
    if (
      current.campaign?.id === id &&
      current.rehydratedCampaignId === id &&
      current.cachedCampaignKey &&
      !current.pendingWrite
    )
      current.setCachedCampaignKey(null);
  }, [id, offered, store]);

  if (!offered) {
    return attempted && listed ? (
      <Notice
        tone="success"
        className={NOTICE_PLACE}
        action={
          // The press goes on to the card, which opens the campaign.
          <Button className="relative z-10">Open</Button>
        }
      >
        {saved ? 'Saved to the server.' : 'This campaign is on the server.'}
      </Notice>
    ) : null;
  }

  async function adopt(): Promise<void> {
    setProblem(null);
    setSaved(false);
    setAdopting(true);
    const saves = useCampaignPersistenceStore.getState();
    const isHere = () => store.getState().campaign?.id === id;
    try {
      // A read can find that the server already has the campaign. A missing
      // record opens the browser copy and returns false, as does a failed read.
      if (!isHere()) {
        const wanted = whileOpen(id);
        if ((await saves.loadCampaign(id)) || !wanted()) return;
      }
      if (!isHere()) {
        setProblem({
          tone: 'error',
          message: 'Could not open this campaign. Use Save to Server again.',
        });
        return;
      }
      const isOpen = whileOpen();
      const session = store.getState().campaign?.coopSession;
      const adopted = await saves.adoptLegacyCampaign();
      setSaved(adopted);
      if (adopted || !isOpen()) return;
      const { saveRefusal, errorMessage } =
        useCampaignPersistenceStore.getState();
      const matchId = sameHostedRoom(
        session,
        store.getState().campaign?.coopSession,
      );
      if (saveRefusal?.code === endedRoomRefusal.code && matchId) {
        // The refusal marked the copy as unadopted, so leaving does not save it.
        await leaveEndedCoopSession(matchId);
        if (!isOpen()) return;
        setProblem({
          tone: 'warning',
          title: 'Co-op Session Ended',
          message:
            'Your campaign is now single-player. It’s still only in this browser.',
        });
        return;
      }
      if (saveRefusal) {
        setProblem({
          tone: 'error',
          message: saveRefusal.message,
          blocked: isLifecycleRefusalCode(saveRefusal.code),
        });
      } else {
        const why =
          errorMessage?.replace(/\.$/, '') ?? 'The save was not confirmed';
        setProblem({
          tone: 'warning',
          message: `${why}. Use Save to Server again.`,
        });
      }
    } finally {
      // A lost reply can still mean the campaign is now on the server.
      setAttempted(true);
      onSettled();
      setAdopting(false);
    }
  }

  return (
    <Notice
      tone={busy ? 'info' : (problem?.tone ?? 'info')}
      title={busy ? undefined : problem?.title}
      className={NOTICE_PLACE}
      data-testid={`campaign-legacy-${id}`}
      action={
        // Keep a second press off the card even while the button is disabled.
        <span
          className="relative z-10"
          onClick={(event) => event.stopPropagation()}
        >
          <Button
            variant="primary"
            className="min-w-32"
            data-testid={`campaign-adopt-${id}`}
            isLoading={busy}
            disabled={problem?.blocked}
            aria-busy={busy}
            onClick={() => void adopt()}
          >
            {busy ? <span className="sr-only">Saving…</span> : 'Save to Server'}
          </Button>
        </span>
      }
    >
      {busy
        ? adopting
          ? 'Saving… Waiting for the server.'
          : 'Checking the server for this campaign…'
        : (problem?.message ?? 'Only in this browser.')}
    </Notice>
  );
}
