import { useMemo } from 'react';

import { useStarMap } from '@/components/campaign/useStarMap';
import { Button, Notice, Select } from '@/components/ui';
import { homeFactionChoices } from '@/lib/campaign/homeFaction';
import {
  campaignDateFrom,
  campaignStartProblem,
} from '@/types/campaign/campaignStart';
import {
  servesFaction,
  type CampaignType,
} from '@/types/campaign/CampaignType';

interface HomeFactionFieldProps {
  readonly campaignType: CampaignType;
  /** `YYYY-MM-DD`. */
  readonly startDate: string;
  readonly homeFaction: string;
  readonly onHomeFactionChange: (faction: string) => void;
}

/** Which House or Clan the force serves; nothing for the other types. */
export function HomeFactionField({
  campaignType,
  startDate,
  homeFaction,
  onHomeFactionChange,
}: HomeFactionFieldProps): React.ReactElement | null {
  const isShown =
    servesFaction(campaignType) &&
    campaignStartProblem(startDate, campaignType) === null;
  const { map, retry } = useStarMap(isShown);
  const isReady = isShown && typeof map !== 'string';
  const choices = useMemo(
    () =>
      isReady
        ? homeFactionChoices(campaignType, campaignDateFrom(startDate))
        : [],
    [campaignType, isReady, startDate],
  );
  if (!isShown) return null;
  if (map === 'failed')
    return (
      <Notice tone="warning" className="mt-4">
        <p>The list of factions could not be loaded.</p>
        <Button size="sm" variant="secondary" onClick={retry}>
          Try Again
        </Button>
      </Notice>
    );
  return (
    <div className="mt-4 max-w-sm">
      <Select
        label="Faction"
        description="People from a faction at war with yours are more likely to leave. You cannot change this later."
        value={homeFaction}
        disabled={!isReady}
        onChange={(event) => onHomeFactionChange(event.target.value)}
        placeholder={isReady ? 'Not Chosen' : 'Loading Factions'}
        options={choices.map(({ name, label }) => ({ value: name, label }))}
      />
    </div>
  );
}
