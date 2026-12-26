/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
import Link from 'next/link';
import { useEffect, useState } from 'react';

import type { ICampaignRepairInfo } from '@/types/campaign/CampaignRepair';

import { IconButton, Notice } from '@/components/ui';

type Receipt = Pick<ICampaignRepairInfo, 'name' | 'repaired'>;

// Hand off only the confirmed deletion to the next list mount in this tab.
// Never put campaign names in a URL or persist a success across reloads.
let pending: Receipt | undefined;

export async function showDeletedOriginal(
  { name, repaired }: Receipt,
  navigate: () => Promise<boolean>,
): Promise<void> {
  const receipt = { name, repaired };
  pending = receipt;
  try {
    if ((await navigate()) === false) throw new Error('Navigation cancelled.');
  } catch (error) {
    if (pending === receipt) pending = undefined;
    throw new Error(
      'The campaign was deleted. Reopen Campaigns to see the list.',
      { cause: error },
    );
  }
}

export function CampaignDeletionNotice(): React.ReactElement | null {
  const [receipt, setReceipt] = useState(() => pending);
  useEffect(() => {
    if (pending === receipt) pending = undefined;
  }, [receipt]);
  if (!receipt) return null;
  const { name, repaired } = receipt;
  return (
    <Notice
      tone="success"
      className="mb-4"
      data-testid="campaign-deletion-notice"
      action={
        <IconButton
          icon="close"
          label="Dismiss Confirmation"
          onClick={() => setReceipt(undefined)}
        />
      }
    >
      <strong>{name}</strong> deleted.{' '}
      {repaired && (
        <>
          <Link
            className="inline-flex min-h-11 max-w-full items-center font-semibold underline md:pointer-fine:min-h-8"
            prefetch={false}
            href={`/gameplay/campaigns/${encodeURIComponent(repaired.campaignId)}`}
          >
            {repaired.name}
          </Link>{' '}
          kept.
        </>
      )}
    </Notice>
  );
}
