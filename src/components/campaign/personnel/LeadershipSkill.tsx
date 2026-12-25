/** One person's Leadership level, and the button that raises it. */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { Button, Notice, StatList, StatRow } from '@/components/ui';
import {
  leadershipRefusal,
  leadershipTraining,
} from '@/lib/campaign/turnover/leadership';
import { trainLeadership } from '@/stores/campaign/campaignPersonnelActions';
import { useSpendableXp } from '@/stores/campaign/campaignPilotRecords';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotById, usePilotSelector } from '@/stores/usePilotStore';

export function LeadershipSkill({
  pilotId,
}: {
  readonly pilotId: string;
}): React.ReactElement | null {
  const entry = useCampaignRosterStore((state) =>
    state.pilots.find((one) => one.pilotId === pilotId),
  );
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  return entry && campaign ? (
    <Leadership key={pilotId} entry={entry} campaign={campaign} />
  ) : null;
}

function Leadership({
  entry,
  campaign,
}: {
  readonly entry: ICampaignRosterEntry;
  readonly campaign: ICampaign;
}): React.ReactElement {
  const pilot = usePilotById(entry.pilotId);
  // Until the records are loaded nobody is known to be without one.
  const loaded = usePilotSelector((state) => state.vaultLoaded);
  const xp = useSpendableXp(entry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const training =
    campaign.coopSession?.mode === 'guest' || leadershipRefusal(entry)
      ? undefined
      : leadershipTraining(entry, campaign.options);

  const raise = async () => {
    setBusy(true);
    setError((await trainLeadership(entry.pilotId)).reason);
    setBusy(false);
  };

  return (
    <div className="space-y-2 text-sm">
      <h3 className="text-text-theme-primary font-semibold">Leadership</h3>
      <StatList>
        <StatRow
          mono={false}
          label="Level"
          value={
            <span data-testid="leadership-level">{entry.leadership ?? 0}</span>
          }
        />
      </StatList>
      <p className="text-text-theme-secondary">
        The highest ranking person of each profession lends this level to their
        profession&apos;s turnover checks.
      </p>
      <Notice>{error}</Notice>
      {training && (
        <Button
          disabled={busy || (!pilot && !loaded) || xp < training.cost}
          aria-describedby={
            xp < training.cost ? 'leadership-missing-xp' : undefined
          }
          onClick={() => void raise()}
        >
          Raise Leadership to {training.level} ({training.cost} XP)
        </Button>
      )}
      {training && xp < training.cost && (
        <p id="leadership-missing-xp" className="text-text-theme-secondary">
          Need {training.cost - xp} more XP.
        </p>
      )}
    </div>
  );
}
