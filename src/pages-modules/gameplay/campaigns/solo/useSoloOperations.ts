/**
 * Fetch a fresh owner view on navigation and serialize proposals. A late
 * response cannot update another screen. The launch response already has
 * the verified opening, so the URL change needs no second server load.
 */
import { useEffect, useRef, useState } from 'react';

import type { ISoloBattleView } from '@/lib/campaign/battle/soloBattleContract';

import {
  announceCampaignSave,
  onCampaignSavedElsewhere,
} from '@/stores/campaign/campaignSaveAnnouncements';

import {
  getSoloScreen,
  sendSoloCommand,
  SoloRequestError,
  type SoloChange,
  type SoloScreen,
} from './soloClient';

export interface ISoloScreenProps {
  readonly campaignId: string;
  readonly matchId?: string;
  readonly onOpen: (matchId?: string) => void;
}

interface ISoloOperations {
  readonly screen: SoloScreen | undefined;
  readonly busy: boolean;
  readonly error: string;
  /** The server does not know this browser as the campaign's owner. */
  readonly signedOut: boolean;
  reload(): void;
  submit(command: SoloChange): Promise<boolean>;
}

function failed(error: unknown): string {
  return error instanceof SoloRequestError
    ? error.message
    : 'No reply from the campaign server. Reload to check the saved state or retry.';
}

export function useSoloOperations({
  campaignId,
  matchId,
  onOpen,
}: ISoloScreenProps): ISoloOperations {
  const [screen, setScreen] = useState<SoloScreen>();
  const [error, setError] = useState('');
  const [signedOut, setSignedOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const pending = useRef(false);
  const active = useRef<AbortController | null>(null);
  const launch = useRef<ISoloBattleView | undefined>(undefined);
  const reload = () => setRevision((n) => n + 1);
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    pending.current = false;
    setError('');
    setSignedOut(false);
    const opening = launch.current;
    launch.current = undefined;
    if (
      opening &&
      opening.session.id === matchId &&
      opening.session.config.campaignId === campaignId
    ) {
      setScreen({ battle: opening });
      setBusy(false);
    } else {
      setBusy(true);
      setScreen(undefined);
      void getSoloScreen(campaignId, matchId, controller.signal)
        .then(
          (view) => {
            if (!controller.signal.aborted) setScreen(view);
          },
          (err) => {
            if (controller.signal.aborted) return;
            setError(failed(err));
            setSignedOut(
              err instanceof SoloRequestError && err.code === 'OWNER_REQUIRED',
            );
          },
        )
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    }
    return () => controller.abort();
  }, [campaignId, matchId, revision]);

  // Another window changed this campaign: show its state without clearing the
  // screen. A failed read leaves the old screen, whose next command the server
  // refuses. While a command runs here, its own answer is awaited instead.
  useEffect(
    () =>
      onCampaignSavedElsewhere((saved) => {
        const signal = active.current?.signal;
        if (saved.campaignId !== campaignId || pending.current || !signal)
          return;
        void getSoloScreen(campaignId, matchId, signal).then(
          (view) => {
            if (!signal.aborted && !pending.current) setScreen(view);
          },
          () => undefined,
        );
      }),
    [campaignId, matchId],
  );

  const submit = async (command: SoloChange): Promise<boolean> => {
    const signal = active.current?.signal;
    if (!screen || busy || pending.current || !signal || signal.aborted)
      return false;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const next = await sendSoloCommand(campaignId, command);
      announceCampaignSave({ campaignId });
      if (signal.aborted) return false;
      if ('receipt' in next) {
        if (
          !('battle' in screen) ||
          screen.battle.session.id !== next.receipt.matchId
        )
          throw new Error('Mismatched receipt');
        setScreen({ battle: { ...screen.battle, receipt: next.receipt } });
      } else if (command.kind === 'Launch' && 'battle' in next) {
        launch.current = next.battle;
        onOpen(next.battle.session.id);
      } else setScreen(next);
      return true;
    } catch (reason) {
      if (signal.aborted) return false;
      setError(failed(reason));
      if (
        reason instanceof SoloRequestError &&
        (reason.code === 'STALE_REVIEW' ||
          reason.code === 'RULES_CONFLICT' ||
          reason.code === 'STALE_ACTION' ||
          reason.code === 'CAMPAIGN_CHANGED')
      ) {
        try {
          const fresh = await getSoloScreen(campaignId, matchId, signal);
          if (!signal.aborted) setScreen(fresh);
        } catch (readError) {
          if (!signal.aborted) setError(failed(readError));
        }
      }
      return false;
    } finally {
      if (!signal.aborted) {
        pending.current = false;
        setBusy(false);
      }
    }
  };
  // Hide the old screen during the render before the navigation effect runs.
  const matches =
    screen &&
    ('desk' in screen
      ? !matchId && screen.desk.campaignId === campaignId
      : screen.battle.session.id === matchId &&
        screen.battle.session.config.campaignId === campaignId);
  return {
    screen: matches ? screen : undefined,
    busy,
    error,
    signedOut,
    reload,
    submit,
  };
}
