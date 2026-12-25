/** Where the campaign's host makes a force. */
import { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Input, Notice } from '@/components/ui';
import { companyTitle } from '@/lib/campaign/campaignForces';
import { addForce } from '@/stores/campaign/campaignForceActions';
import { FormationLevel } from '@/types/campaign/enums';

export function AddForce({
  campaign,
}: {
  readonly campaign: ICampaign;
}): React.ReactElement | null {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (campaign.coopSession?.mode === 'guest') return null;

  const create = async (level?: FormationLevel.COMPANY): Promise<void> => {
    setBusy(true);
    const refusal = await addForce(name, level);
    setError(refusal);
    if (refusal === null) setName('');
    setBusy(false);
  };
  return (
    <CampaignPanel className="mt-6" title="New Force">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <Input
            label="New Force Name"
            value={name}
            required
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="flex gap-3 max-sm:w-full max-sm:*:flex-1">
          <Button type="submit" disabled={busy}>
            Add Force
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void create(FormationLevel.COMPANY)}
          >
            Add {companyTitle(campaign.campaignType)}
          </Button>
        </div>
      </form>
      <Notice className="mt-3">{error}</Notice>
    </CampaignPanel>
  );
}
