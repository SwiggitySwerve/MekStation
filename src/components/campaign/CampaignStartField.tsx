/** The date a new campaign begins on, with common years one click away. */
import { Button, Input, pressedTint, Select } from '@/components/ui';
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
  asList = false,
}: {
  /** `YYYY-MM-DD`. */
  readonly value: string;
  readonly onChange: (day: string) => void;
  /** The common years as one list, for a small dialog. */
  readonly asList?: boolean;
}): React.ReactElement {
  // Every company may begin in these years; the type is judged by its own step.
  const problem = campaignStartProblem(value, CampaignType.MERCENARY);
  const dateField = (
    <Input
      type="date"
      variant={asList ? 'compact' : 'default'}
      label="Start Date"
      value={value}
      min={EARLIEST_CAMPAIGN_START}
      max={LATEST_CAMPAIGN_START}
      error={problem ?? undefined}
      onChange={({ target }) => onChange(target.value)}
      data-testid="campaign-start-date"
    />
  );
  if (asList) {
    const common = COMMON_CAMPAIGN_STARTS.some(({ date }) => date === value);
    return (
      <div className="space-y-4">
        <Select
          variant="compact"
          label="Start Era"
          value={common ? value : ''}
          placeholder={common ? undefined : 'Another Date'}
          options={COMMON_CAMPAIGN_STARTS.map(({ date, label }) => ({
            value: date,
            label,
          }))}
          onChange={({ target }) => onChange(target.value)}
        />
        {dateField}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="sm:max-w-52">{dateField}</div>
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
