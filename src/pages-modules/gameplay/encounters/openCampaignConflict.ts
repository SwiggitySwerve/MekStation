import type { NextRouter } from 'next/router';

import type { ToastConfig } from '@/components/shared/Toast';
import type { ICampaign } from '@/types/campaign/Campaign';

import { campaignSaveHref } from '@/components/campaign/campaignSaveStatus';
import { EncounterSessionRefused } from '@/services/encounter/EncounterLifecycle';
import { NoAnswerError } from '@/utils/loadJson';

/**
 * A battle of another campaign cannot open its campaign: the open one has
 * unsaved changes the server refused, and would lose them.
 */
export class OpenCampaignConflict extends Error {
  readonly campaignId: string;

  constructor({ id, name }: Pick<ICampaign, 'id' | 'name'>) {
    super(
      `The open campaign “${name}” has unsaved changes that conflict with a newer version of it. Settle them under Campaign Save first.`,
    );
    this.name = 'OpenCampaignConflict';
    this.campaignId = id;
  }
}

/** How browsers word a request that got no answer; other faults keep theirs. */
const NO_ANSWER = /failed to fetch|networkerror|load failed/i;

const isLostRequest = (error: unknown): boolean =>
  error instanceof TypeError && NO_ANSWER.test(error.message);

/** What the player is told about a start: that it works, or why it does not. */
export interface IBattleToast extends Pick<
  ToastConfig,
  'message' | 'action' | 'duration'
> {
  readonly variant: 'success' | 'error';
  /** Nobody refused it: no clear answer came, so the same start may work now. */
  readonly unanswered?: boolean;
  /** The encounter no longer exists, so none of its battles can start. */
  readonly gone?: boolean;
}

/** Why a battle could not be prepared or started, in words for the player. */
export function battleFailureMessage(error: unknown, fallback: string): string {
  if (isLostRequest(error))
    return 'MekStation did not answer. Check the connection and try again.';
  return error instanceof Error ? error.message : fallback;
}

/** Why a battle could not start, with what is known about another try. */
export function battleFailureToast(
  error: unknown,
  fallback: string,
  router: Pick<NextRouter, 'push'>,
): IBattleToast & { readonly variant: 'error' } {
  return {
    message: battleFailureMessage(error, fallback),
    variant: 'error',
    ...((isLostRequest(error) || error instanceof NoAnswerError) && {
      unanswered: true,
    }),
    ...(error instanceof EncounterSessionRefused &&
      error.encounterGone && { gone: true }),
    ...(error instanceof OpenCampaignConflict && {
      action: {
        label: 'Open Campaign Save',
        onClick: () => void router.push(campaignSaveHref(error.campaignId)),
      },
    }),
  };
}
