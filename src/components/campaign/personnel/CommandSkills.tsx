/** One person's command skills, and the buttons that raise them. */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { Button, Notice, StatList, StatRow } from '@/components/ui';
import {
  COMMAND_SKILLS,
  type CommandSkill,
  commandSkillRefusal,
  commandSkillTraining,
} from '@/lib/campaign/turnover/commandSkills';
import { trainCommandSkill } from '@/stores/campaign/campaignPersonnelActions';
import { useSpendableXp } from '@/stores/campaign/campaignPilotRecords';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotById, usePilotSelector } from '@/stores/usePilotStore';

const WORDS: Record<
  CommandSkill,
  { readonly name: string; readonly about: string }
> = {
  leadership: {
    name: 'Leadership',
    about:
      "The highest ranking person of each profession lends this level to their profession's turnover checks.",
  },
  strategy: {
    name: 'Strategy',
    about:
      'Reinforcements arrive this many turns sooner in a battle of the force this person commands.',
  },
  tactics: {
    name: 'Tactics',
    about:
      'Helps the force this person commands get away when the enemy catches it on its way to a battle.',
  },
};

export function CommandSkills({
  pilotId,
}: {
  readonly pilotId: string;
}): React.ReactElement | null {
  const entry = useCampaignRosterStore((state) =>
    state.pilots.find((one) => one.pilotId === pilotId),
  );
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  return entry && campaign ? (
    <div className="space-y-4">
      {COMMAND_SKILLS.map((skill) => (
        <OneSkill
          key={`${pilotId}-${skill}`}
          skill={skill}
          entry={entry}
          campaign={campaign}
        />
      ))}
    </div>
  ) : null;
}

function OneSkill({
  skill,
  entry,
  campaign,
}: {
  readonly skill: CommandSkill;
  readonly entry: ICampaignRosterEntry;
  readonly campaign: ICampaign;
}): React.ReactElement {
  const pilot = usePilotById(entry.pilotId);
  // Until the records are loaded nobody is known to be without one.
  const loaded = usePilotSelector((state) => state.vaultLoaded);
  const xp = useSpendableXp(entry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const { name, about } = WORDS[skill];
  const missingXpId = `${skill}-missing-xp`;

  const training =
    campaign.coopSession?.mode === 'guest' || commandSkillRefusal(entry)
      ? undefined
      : commandSkillTraining(skill, entry, campaign.options);

  const raise = async () => {
    setBusy(true);
    setError((await trainCommandSkill(entry.pilotId, skill)).reason);
    setBusy(false);
  };

  return (
    <div className="space-y-2 text-sm">
      <h3 className="text-text-theme-primary font-semibold">{name}</h3>
      <StatList>
        <StatRow
          mono={false}
          label="Level"
          value={
            <span data-testid={`${skill}-level`}>{entry[skill] ?? 0}</span>
          }
        />
      </StatList>
      <p className="text-text-theme-secondary">{about}</p>
      <Notice>{error}</Notice>
      {training && (
        <Button
          disabled={busy || (!pilot && !loaded) || xp < training.cost}
          aria-describedby={xp < training.cost ? missingXpId : undefined}
          onClick={() => void raise()}
        >
          Raise {name} to {training.level} ({training.cost} XP)
        </Button>
      )}
      {training && xp < training.cost && (
        <p id={missingXpId} className="text-text-theme-secondary">
          Need {training.cost - xp} more XP.
        </p>
      )}
    </div>
  );
}
