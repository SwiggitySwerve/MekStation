import type { NextRouter } from 'next/router';

import type { ToastConfig } from '@/components/shared/Toast';
import type { ICampaign } from '@/types/campaign/Campaign';

import { campaignSaveHref } from '@/components/campaign/campaignSaveStatus';

/**
 * A battle of another campaign cannot open its campaign: the open one has
 * unsaved changes the server refused, and would lose them.
 */
export class OpenCampaignConflict extends Error {
  readonly campaignId: string;

  constructor({ id, name }: Pick<ICampaign, 'id' | 'name'>) {
    super(
      `The open campaign “${name}” has unsaved changes that conflict with a newer version of it. Settle this under Campaign Save on its page, then try again.`,
    );
    this.name = 'OpenCampaignConflict';
    this.campaignId = id;
  }
}

/** Why a battle could not be prepared, with the way to settle a conflict. */
export function battleFailureToast(
  error: unknown,
  fallback: string,
  router: Pick<NextRouter, 'push'>,
): Pick<ToastConfig, 'message' | 'action'> & { variant: 'error' } {
  return {
    message: error instanceof Error ? error.message : fallback,
    variant: 'error',
    ...(error instanceof OpenCampaignConflict && {
      action: {
        label: 'Open Campaign Save',
        onClick: () => void router.push(campaignSaveHref(error.campaignId)),
      },
    }),
  };
}
