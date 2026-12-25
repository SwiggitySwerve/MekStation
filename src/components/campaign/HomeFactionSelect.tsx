import { useMemo } from 'react';

import type { CampaignType } from '@/types/campaign/CampaignType';

import { useStarMap } from '@/components/campaign/useStarMap';
import { Button, Notice, Select } from '@/components/ui';
import { homeFactionChoices } from '@/lib/campaign/homeFaction';

interface HomeFactionSelectProps {
  readonly campaignType: CampaignType;
  readonly date: Date;
  readonly value: string;
  readonly disabled?: boolean;
  readonly onChange: (faction: string) => void;
}

/** The Houses or Clans a force of this type can serve on `date`. */
export function HomeFactionSelect({
  campaignType,
  date,
  value,
  disabled = false,
  onChange,
}: HomeFactionSelectProps): React.ReactElement {
  const { map, retry } = useStarMap();
  const isReady = typeof map !== 'string';
  const day = date.getTime();
  const choices = useMemo(
    () => (isReady ? homeFactionChoices(campaignType, new Date(day)) : []),
    [campaignType, isReady, day],
  );
  if (map === 'failed')
    return (
      <Notice tone="warning">
        <p>The list of factions could not be loaded.</p>
        <Button size="sm" variant="secondary" onClick={retry}>
          Try Again
        </Button>
      </Notice>
    );
  return (
    <Select
      label="Faction"
      description="People from a faction at war with yours are more likely to leave. You cannot change this later."
      value={value}
      disabled={disabled || !isReady}
      onChange={(event) => onChange(event.target.value)}
      placeholder={isReady ? 'Not Chosen' : 'Loading Factions'}
      options={choices.map(({ name, label }) => ({ value: name, label }))}
    />
  );
}
