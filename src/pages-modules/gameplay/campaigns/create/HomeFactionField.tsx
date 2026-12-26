import { HomeFactionSelect } from '@/components/campaign/HomeFactionSelect';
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
  if (
    !servesFaction(campaignType) ||
    campaignStartProblem(startDate, campaignType) !== null
  )
    return null;
  return (
    <div className="mt-4 max-w-sm">
      <HomeFactionSelect
        campaignType={campaignType}
        date={campaignDateFrom(startDate)}
        value={homeFaction}
        onChange={onHomeFactionChange}
      />
    </div>
  );
}
