/**
 * Reads and changes the shared battle rules for one co-op session. It reads
 * on mount, on `refreshKey` (counts `promptsRulesRead` frames), on window focus and on
 * request; it never polls. Only the newest answer is shown.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  BattleRulesRequest,
  SharedRulesView,
} from '@/types/campaign/SharedBattleRules';
import type { SetHouseRules } from '@/types/campaign/SoloCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { sameCampaignHead } from '@/lib/campaign/authority/campaignHeadEquality';
import { campaignEventFromMessage } from '@/lib/campaign/coop/campaignSyncTransport';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import {
  postBattleRules,
  type IBattleRulesTarget,
} from './sharedBattleRulesClient';

export interface ISharedBattleRules {
  readonly view?: SharedRulesView;
  /** The last read failure; cleared by the next successful read. */
  readonly loadError: string;
  /** The last save or acknowledgement failure; cleared by the next one. */
  readonly actionError: string;
  readonly busy: boolean;
  readonly refresh: () => void;
  readonly save: (command: SetHouseRules) => Promise<boolean>;
  readonly acknowledge: () => Promise<boolean>;
}

/**
 * A saved campaign frame, or this match's notice that the rules or their
 * reviews changed. It is only a prompt to read them again: never applied,
 * acknowledged or trusted for the rules themselves.
 */
export function promptsRulesRead(
  message: IServerMessage,
  matchId: string | undefined,
): boolean {
  return (
    campaignEventFromMessage(message) !== null ||
    (message.kind === 'CampaignRulesChanged' && message.matchId === matchId)
  );
}

/** Keeps the head's identity while it is unchanged, so a review stays valid. */
function sameHeadView(
  previous: SharedRulesView | undefined,
  next: SharedRulesView,
): SharedRulesView {
  const head = previous?.editHead;
  if (!head || !next.editHead) return next;
  return sameCampaignHead(head, next.editHead)
    ? { ...next, editHead: head }
    : next;
}

export function useSharedBattleRules(
  target: IBattleRulesTarget,
  refreshKey: unknown,
): ISharedBattleRules {
  const { campaignId, sessionId, wireToken } = target;
  const [view, setView] = useState<SharedRulesView>();
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const sent = useRef(0);
  const shown = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Resolves true when this answer is the newest one shown. */
  const send = useCallback(
    async (request: BattleRulesRequest, read: boolean) => {
      const order = (sent.current += 1);
      const result = await postBattleRules(
        { campaignId, sessionId, wireToken },
        request,
      );
      const newest = mounted.current && order > shown.current;
      if (newest && result.ok) {
        shown.current = order;
        setView((previous) => sameHeadView(previous, result.view));
        setLoadError('');
      } else if (newest && read && !result.ok) {
        setLoadError(result.error);
      }
      return { result, newest };
    },
    [campaignId, sessionId, wireToken],
  );

  const refresh = useCallback(() => {
    void send({ kind: 'ReviewHouseRules' }, true);
  }, [send]);

  const act = useCallback(
    async (request: BattleRulesRequest): Promise<boolean> => {
      setBusy(true);
      setActionError('');
      const { result, newest } = await send(request, false);
      if (!mounted.current) return result.ok;
      setBusy(false);
      if (!result.ok) setActionError(result.error);
      // A refusal may mean the rules moved, and a later read may have
      // answered first; either way show the latest and keep any draft.
      if (!result.ok || !newest) refresh();
      return result.ok;
    },
    [refresh, send],
  );

  const save = useCallback((command: SetHouseRules) => act(command), [act]);

  const acknowledge = useCallback(async () => {
    if (!view?.offerId) return false;
    return act({
      kind: 'AcknowledgeHouseRules',
      offerId: view.offerId,
      digest: reviewHouseRules(view.selection).digest,
    });
  }, [act, view]);

  useEffect(() => {
    refresh();
  }, [refresh, refreshKey]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  return { view, loadError, actionError, busy, refresh, save, acknowledge };
}
