/** The House or Clan of a campaign; other kinds of force show nothing. */
import { Select } from '@/components/ui';
import {
  campaignFactionChoices,
  campaignFactionsOn,
} from '@/lib/campaign/campaignFaction';
import { CampaignType } from '@/types/campaign/CampaignType';

export function CampaignFactionField({
  type,
  date,
  value,
  onChange,
  disabled,
}: {
  readonly type: CampaignType;
  /** Only factions that exist then are offered. */
  readonly date: Date;
  /** Absent: none was chosen. */
  readonly value?: string;
  readonly onChange: (faction: string) => void;
  readonly disabled?: boolean;
}): React.ReactElement | null {
  if (campaignFactionChoices(type).length === 0) return null;
  const living = campaignFactionsOn(type, date);
  // One chosen earlier stays listed after its last year.
  const shown =
    value && !living.includes(value) ? [value, ...living] : [...living];
  const label = type === CampaignType.CLAN ? 'Clan' : 'House';
  return (
    <div className="sm:max-w-52">
      <Select
        id="campaign-faction"
        label={label}
        value={value ?? ''}
        disabled={disabled}
        options={[
          ...(value
            ? []
            : [{ value: '', label: 'Not Chosen', disabled: true }]),
          ...shown.map((name) => ({ value: name, label: name })),
        ]}
        onChange={({ target }) => onChange(target.value)}
        data-testid="campaign-faction-select"
      />
    </div>
  );
}
