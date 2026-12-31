/** The save of an already applied trade, shared by orders and roster changes. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { toast } from '@/components/shared/Toast';
import { NoAnswerError, untilAnswered } from '@/utils/loadJson';

import { keepUndecidedTrade } from './campaignTradeConfirmation';
import { finishTradeCopy } from './campaignWindowCopies';
import { settleCampaignWrites } from './campaignWriteReceipt';
import {
  type CampaignPersistenceSaveResult,
  coopRecordAuthHeaders,
  useCampaignPersistenceStore,
  tradeConfirmation,
} from './useCampaignPersistenceStore';

type TradeSettlement =
  | { readonly status: 'saved' }
  | {
      readonly status: 'refused' | 'pending';
      readonly reason: string;
      /** The source has not said whether it has the trade, or can still get it. */
      readonly undecided?: true;
    };

/**
 * Only retry the save. Repeating the action could create another order.
 * The save queue recognises a row that holds the same change. After a lost
 * reply or a temporary error (5xx, 408, 429) the first save can be stored or
 * still on its way: neither a later refusal nor a read without the trade
 * disproves it. The server settles it by the save's ID.
 */
export async function settleTrade(
  campaign: ICampaign,
  isOpen: () => boolean,
  unchangedSince: () => boolean,
  rollback: () => void,
): Promise<TradeSettlement> {
  const confirmTrade = tradeConfirmation(isOpen, unchangedSince);
  const { editSeq } = useCampaignPersistenceStore.getState();
  // Nothing is sent when the page closes. A later edit, with the trade it was
  // made on, becomes an ordinary unsaved copy for the page that opens next.
  // Hiding alone keeps it private: this page can still get its answer.
  const keepEditOnClose = (): void => {
    const edited =
      !unchangedSince() ||
      useCampaignPersistenceStore.getState().editSeq !== editSeq;
    if (edited && confirmTrade.current()) finishTradeCopy(campaign.id);
  };
  window.addEventListener('pagehide', keepEditOnClose);
  try {
    const outcome = await confirm(campaign, confirmTrade);
    if (outcome.status === 'refused') finishTradeCopy(campaign.id, rollback);
    if (
      outcome.status === 'pending' &&
      confirmTrade.current() &&
      !unchangedSince()
    )
      finishTradeCopy(campaign.id);
    // Its saves outlive this check: a later failed edit must settle them too
    // before it may put an older copy back.
    if (outcome.status === 'pending' && outcome.undecided)
      keepUndecidedTrade(
        confirmTrade,
        useCampaignPersistenceStore.getState().baseVersion,
      );
    return outcome;
  } finally {
    window.removeEventListener('pagehide', keepEditOnClose);
    confirmTrade.finish();
  }
}

async function confirm(
  campaign: ICampaign,
  confirmTrade: ReturnType<typeof tradeConfirmation>,
): Promise<TradeSettlement> {
  const { isOpen, unchangedSince } = confirmTrade;
  const { instanceId } = useCampaignPersistenceStore.getState().metadata;
  let unanswered = false;
  let result: CampaignPersistenceSaveResult;
  try {
    result = await untilAnswered(
      async (): Promise<CampaignPersistenceSaveResult> => {
        if (!isOpen()) return { status: 'skipped' };
        const saved = await useCampaignPersistenceStore
          .getState()
          .saveCampaign({ quiet: true, confirmTrade });
        if (
          saved.status === 'error' &&
          (saved.temporary === 'unanswered' ||
            (unanswered && saved.temporary === 'busy')) &&
          isOpen()
        )
          throw new NoAnswerError('No answer to the campaign save');
        return saved;
      },
      () => {
        if (!unanswered)
          toast({
            message:
              'Checking whether the trade was saved. Wait for confirmation before trying again.',
            variant: 'warning',
            duration: 7000,
          });
        unanswered = true;
      },
    );
  } catch (error) {
    result = {
      status: 'error',
      errorMessage:
        error instanceof Error ? error.message : 'The change failed.',
    };
  }
  if (result.status === 'saved') return { status: 'saved' };
  let mayBeStored = confirmTrade.unanswered && isOpen();
  // A conflict names a newer row, which no save sent before it can replace. A
  // skipped retry proves nothing: only the page's copy was replaced.
  if (mayBeStored && result.status !== 'conflict') {
    const outcome = await settleCampaignWrites(
      {
        campaignId: campaign.id,
        rootForceId: campaign.rootForceId,
        instanceId,
      },
      confirmTrade,
      coopRecordAuthHeaders(campaign),
    );
    if (outcome === 'stored' && confirmTrade.current()) {
      const saved = await useCampaignPersistenceStore
        .getState()
        .saveCampaign({ quiet: true, confirmTrade });
      if (saved.status === 'saved') return { status: 'saved' };
    }
    mayBeStored = outcome !== 'spent';
    // The page already has another copy, and no save of the trade can land.
    if (outcome === 'spent' && isOpen() && !confirmTrade.current())
      return {
        status: 'refused',
        reason:
          result.status === 'error'
            ? result.errorMessage
            : 'The trade was not saved. Check the campaign and try it again.',
      };
  }
  if (!isOpen())
    return {
      status: 'pending',
      reason:
        'Check the trade in the campaign you left. Only try again if it was not saved.',
    };
  if (result.status !== 'conflict' && !confirmTrade.current())
    return {
      status: 'pending',
      reason:
        'A different copy of the campaign is open. Check the trade before trying again.',
    };
  if (mayBeStored)
    return {
      status: 'pending',
      undecided: true,
      reason:
        'The server may already have stored it, so the change was kept. Check the save status before trying again.',
    };
  const reason =
    result.status === 'error'
      ? result.errorMessage
      : 'The save was refused; resync and retry.';
  // Only a co-op conflict installs the server copy. For other refusals a
  // later edit may already be saving the trade with its roster and forces.
  const installed = campaign.coopSession && result.status === 'conflict';
  if (!installed && !unchangedSince())
    return {
      status: 'pending',
      reason: `${reason.replace(/\.?$/, '.')} The campaign has changed since, so the change was kept. It was not saved by this request. Check the save status before trying again.`,
    };
  return { status: 'refused', reason };
}
