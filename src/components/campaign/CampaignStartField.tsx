/** The date a new campaign begins on, with common years one click away. */
import { Button, Input, pressedTint } from '@/components/ui';
import {
  campaignStartProblem,
  COMMON_CAMPAIGN_STARTS,
  EARLIEST_CAMPAIGN_START,
  LATEST_CAMPAIGN_START,
} from '@/types/campaign/campaignStart';
import { CampaignType } from '@/types/campaign/CampaignType';

export function CampaignStartField({
  value,
  onChange,
}: {
  /** `YYYY-MM-DD`. */
  readonly value: string;
  readonly onChange: (day: string) => void;
}): React.ReactElement {
  // Every company may begin in these years; the type is judged by its own step.
  const problem = campaignStartProblem(value, CampaignType.MERCENARY);
  return (
    <div className="space-y-2">
      <div className="sm:max-w-52">
        <Input
          type="date"
          label="Start Date"
          value={value}
          min={EARLIEST_CAMPAIGN_START}
          max={LATEST_CAMPAIGN_START}
          error={problem ?? undefined}
          onChange={({ target }) => onChange(target.value)}
          data-testid="campaign-start-date"
        />
      </div>
      <div
        role="group"
        aria-label="Common Start Years"
        className="flex flex-wrap gap-2"
      >
        {COMMON_CAMPAIGN_STARTS.map(({ date, label }) => (
          <Button
            key={date}
            type="button"
            variant="secondary"
            aria-pressed={date === value}
            className={pressedTint}
            onClick={() => onChange(date)}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}
