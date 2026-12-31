import { useState } from 'react';

import { toast } from '@/components/shared/Toast';
import { Button, Notice } from '@/components/ui';
import { whileOpen } from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

/** A campaign in this browser that was missing from the last server list. */
export function CampaignAdoptionNotice({
  id,
  name,
  onSettled,
}: {
  readonly id: string;
  readonly name: string;
  readonly onSettled: () => void;
}): React.ReactElement {
  const store = useCampaignStore();
  const [adopting, setAdopting] = useState(false);

  async function adopt(): Promise<void> {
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
        toast({
          variant: 'error',
          message: `Could not open ${name}. Try Adopt again.`,
        });
        return;
      }
      const isOpen = whileOpen();
      if ((await saves.adoptLegacyCampaign()) || !isOpen()) return;
      const { saveRefusal, errorMessage } =
        useCampaignPersistenceStore.getState();
      if (saveRefusal) {
        toast({
          variant: 'error',
          message: `${name} could not be adopted. ${saveRefusal.message}`,
        });
      } else {
        const why =
          errorMessage?.replace(/\.$/, '') ?? 'Adoption was not confirmed';
        toast({
          variant: 'warning',
          message: `${why}. If ${name} still shows Adopt, try again.`,
        });
      }
    } finally {
      // A lost reply can still mean the campaign is now on the server.
      onSettled();
      setAdopting(false);
    }
  }

  return (
    <Notice
      tone="warning"
      className="mb-3"
      data-testid={`campaign-legacy-${id}`}
      action={
        // Keep a second press off the card even while the button is disabled.
        <span
          className="relative z-10"
          onClick={(event) => event.stopPropagation()}
        >
          <Button
            variant="secondary"
            data-testid={`campaign-adopt-${id}`}
            isLoading={adopting}
            onClick={() => void adopt()}
          >
            {adopting ? 'Adopting…' : 'Adopt'}
          </Button>
        </span>
      }
    >
      Stored only in this browser. Adopt it onto this server to share it with
      other players.
    </Notice>
  );
}
