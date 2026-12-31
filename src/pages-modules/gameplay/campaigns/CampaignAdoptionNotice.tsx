import { useEffect, useState } from 'react';
import { useStore } from 'zustand';

import type { NoticeTone } from '@/components/ui/Notice';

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
  readonly title: string;
  readonly message: string;
  readonly tone: 'error' | 'warning';
  readonly blocked?: boolean;
}

/** Under the facts, as wide as the card: its arrow is on the title's line. */
const PLACE = 'mt-3 -mr-4';
/** The icon stands on the title's line. */
const TITLED_PLACE = `${PLACE} [&>svg]:mt-0.5 [&>svg]:self-start`;
/** Only the icon of a warning is amber, so the button is the one yellow area. */
const QUIET_FRAME = '!border-edge-box !bg-surface-raised/50';
/** Open takes the place of Save: a line of its own on a phone, else beside the text. */
const BUTTON_PLACE = 'min-w-32 max-md:w-full';
const RISK = "Clearing this browser's data would delete this copy.";

/** What this copy is, for the open campaign. A copy put aside does not say. */
type CopyKind = 'single-player' | 'hosted' | 'joined' | undefined;

/**
 * Before the save. The server stores a copy with its session unless that has
 * ended (`api/campaigns/[id]/adopt`), and saving never ends one.
 */
const OFFERED: Readonly<Record<NonNullable<CopyKind>, string>> = {
  'single-player': `Single-player. ${RISK}`,
  hosted: `${RISK} Saving does not end its co-op session. If that is already over, the campaign becomes single-player.`,
  joined: `A co-op campaign you joined. ${RISK}`,
};

/** After it. A session the server does not know is stored too, so not "open". */
const SAVED: Partial<Record<NonNullable<CopyKind>, string>> = {
  'single-player': 'It is single-player.',
  hosted: 'It keeps its co-op session.',
};

/** Keeps "co-op" on one line. */
function Words({ children }: { readonly children: string }) {
  return children.split(/(co-op)/i).map((part, index) =>
    index % 2 ? (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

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
  const kind = useStore(store, ({ campaign }): CopyKind => {
    if (campaign?.id !== id) return undefined;
    if (!campaign.coopSession) return 'single-player';
    if (campaign.coopSession.mode === 'guest') return 'joined';
    return campaign.coopSession.matchId ? 'hosted' : undefined;
  });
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
    const text = !saved
      ? 'This campaign is on the server.'
      : ended
        ? 'Its co-op session has ended, so it is now single-player.'
        : kind && SAVED[kind];
    return (
      <Notice
        tone="success"
        title={saved ? 'Saved to the Server' : undefined}
        className={TITLED_PLACE}
        action={
          // The press goes on to the card, which opens the campaign.
          <Button variant={variant} className={`relative z-10 ${BUTTON_PLACE}`}>
            Open
          </Button>
        }
      >
        {text && <Words>{text}</Words>}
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
          title: 'Not Saved',
          message: 'Could not open this campaign. Use Save to Server again.',
        });
        return;
      }
      const isOpen = whileOpen();
      const sessionBefore = store.getState().campaign?.coopSession;
      const adopted = await saves.adoptLegacyCampaign();
      setSaved(adopted);
      if (adopted || !isOpen()) return;
      const { saveRefusal, errorMessage } =
        useCampaignPersistenceStore.getState();
      const matchId = sameHostedRoom(
        sessionBefore,
        store.getState().campaign?.coopSession,
      );
      if (saveRefusal?.code === endedRoomRefusal.code && matchId) {
        // The refusal marked the copy as unadopted, so leaving does not save it.
        await leaveEndedCoopSession(matchId);
        if (!isOpen()) return;
        setEnded(true);
        setProblem({
          tone: 'warning',
          title: 'Co-op Session Ended',
          message: `It ended for everyone. This campaign is now single-player, but not on the server yet. ${RISK}`,
        });
        return;
      }
      if (saveRefusal) {
        refused = isLifecycleRefusalCode(saveRefusal.code);
        setProblem({
          tone: 'error',
          title: 'Not Saved',
          message:
            saveRefusal.code === endedRoomRefusal.code &&
            sessionBefore?.mode === 'guest'
              ? 'The co-op session you joined has ended.'
              : saveRefusal.message,
          blocked: refused,
        });
      } else {
        const why = errorMessage ? `${errorMessage.replace(/\.$/, '')}. ` : '';
        setProblem({
          tone: 'warning',
          title: 'Save Not Confirmed',
          message: `${why}Use Save to Server again.`,
        });
      }
    } finally {
      // A lost reply can still mean the campaign is now on the server.
      setAttempted(true);
      onSettled(refused);
      setAdopting(false);
    }
  }

  // There is always a title, so the button does not move while it saves.
  const {
    tone,
    title,
    message,
  }: { tone: NoticeTone; title: string; message: string } = adopting
    ? { tone: 'info', title: 'Saving', message: 'Waiting for the server…' }
    : busy
      ? {
          tone: 'info',
          title: 'Checking the Server',
          message: 'Looking for this campaign…',
        }
      : (problem ?? {
          // The only copy is at risk until the server has it.
          tone: 'warning',
          title: 'Only in This Browser',
          message: kind ? OFFERED[kind] : RISK,
        });
  return (
    <Notice
      tone={tone}
      className={`${TITLED_PLACE} ${tone === 'warning' ? QUIET_FRAME : ''}`}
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
      {/* In the normal text colour, unlike the title that Notice draws. */}
      <p className="font-semibold">{title}</p>
      <p>
        <Words>{message}</Words>
      </p>
    </Notice>
  );
}
