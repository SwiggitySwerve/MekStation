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
const PLACE = 'mt-3 -mr-4';
/** On a phone the icon stands on the first line: the text may need a second. */
const NOTICE_PLACE = `${PLACE} max-md:[&>svg]:mt-0.5 max-md:[&>svg]:self-start`;
/** With a title the icon stands on its line. */
const TITLED_PLACE = `${PLACE} [&>svg]:mt-0.5 [&>svg]:self-start`;
/** Open takes the place of Save: a line of its own on a phone, else beside the text. */
const BUTTON_PLACE = 'min-w-32 max-md:w-full';
const ENDED_TITLE = 'Co-op Session Ended';

/** Keep the result beside the campaign, even if the refreshed list reorders it. */
export function CampaignAdoptionNotice({
  id,
  offered,
  listed,
  checking,
  primary = true,
  onSettled,
}: {
  readonly id: string;
  readonly offered: boolean;
  readonly listed: boolean;
  readonly checking: boolean;
  /** Whether its button is the page's next step. */
  readonly primary?: boolean;
  /** `refused`: pressing Save again cannot help. */
  readonly onSettled: (refused: boolean) => void;
}): React.ReactElement | null {
  const store = useCampaignStore();
  const [adopting, setAdopting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  // The server took this copy, not just some copy of the same campaign.
  const [saved, setSaved] = useState(false);
  // This card left an ended room, so the campaign is single-player since.
  const [ended, setEnded] = useState(false);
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

  const variant = primary ? 'primary' : 'secondary';

  if (!offered) {
    if (!attempted || !listed) return null;
    const alone = saved && ended;
    return (
      <Notice
        tone="success"
        title={alone ? 'Saved to the Server' : undefined}
        className={alone ? TITLED_PLACE : NOTICE_PLACE}
        action={
          // The press goes on to the card, which opens the campaign.
          <Button variant={variant} className={`relative z-10 ${BUTTON_PLACE}`}>
            Open
          </Button>
        }
      >
        {alone
          ? 'Open it to play alone.'
          : saved
            ? 'Saved to the server.'
            : 'This campaign is on the server.'}
      </Notice>
    );
  }

  async function adopt(): Promise<void> {
    setProblem(null);
    setSaved(false);
    setAdopting(true);
    let refused = false;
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
        setEnded(true);
        setProblem({
          tone: 'warning',
          title: ENDED_TITLE,
          message:
            'Now single-player and only in this browser. Save it to keep it safe.',
        });
        return;
      }
      if (saveRefusal) {
        refused = isLifecycleRefusalCode(saveRefusal.code);
        setProblem({
          tone: 'error',
          message: saveRefusal.message,
          blocked: refused,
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
      onSettled(refused);
      setAdopting(false);
    }
  }

  // The title stays through the next save, so the button does not move.
  const title = busy ? (ended ? ENDED_TITLE : undefined) : problem?.title;
  const waiting = adopting
    ? 'Saving… Waiting for the server.'
    : 'Checking the server for this campaign…';
  return (
    <Notice
      // The only copy is at risk until the server has it.
      tone={busy ? 'info' : (problem?.tone ?? 'warning')}
      className={title ? TITLED_PLACE : NOTICE_PLACE}
      data-testid={`campaign-legacy-${id}`}
      action={
        // Keep a second press off the card even while the button is disabled.
        <span
          className="relative z-10 max-md:w-full"
          onClick={(event) => event.stopPropagation()}
        >
          <Button
            variant={variant}
            className={BUTTON_PLACE}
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
      {/* In the normal text colour: only the icon, the frame and the button are amber. */}
      {title && <p className="font-semibold">{title}</p>}
      <p>
        {busy
          ? waiting
          : (problem?.message ??
            'Only in this browser. Save it to keep it safe.')}
      </p>
    </Notice>
  );
}
