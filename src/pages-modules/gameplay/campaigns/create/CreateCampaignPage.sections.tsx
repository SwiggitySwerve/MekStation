import type { AppIconName } from '@/components/ui/AppIcon';

import { CampaignChoiceCard } from '@/components/campaign/CampaignChoiceCard';
import { CampaignFactionField } from '@/components/campaign/CampaignFactionField';
import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignStartField } from '@/components/campaign/CampaignStartField';
import { campaignFactionName } from '@/components/campaign/factionName';
import { Input, Textarea } from '@/components/ui';
import { ALL_PRESETS, CampaignPreset } from '@/types/campaign/CampaignPreset';
import { campaignDateFrom } from '@/types/campaign/campaignStart';
import {
  CAMPAIGN_TYPE_DESCRIPTIONS,
  CAMPAIGN_TYPE_DISPLAY,
  CampaignType,
} from '@/types/campaign/CampaignType';

import type {
  BasicInfoStepProps,
  CampaignTypeStepProps,
  PresetStepProps,
  ReviewStepProps,
} from './CreateCampaignPage.types';

const TYPE_ICONS: Record<CampaignType, AppIconName> = {
  [CampaignType.MERCENARY]: 'money',
  [CampaignType.HOUSE_COMMAND]: 'shield',
  [CampaignType.CLAN]: 'star',
  [CampaignType.PIRATE]: 'destroyed',
  [CampaignType.COMSTAR]: 'network',
};

const PRESET_ICONS: Record<CampaignPreset, AppIconName> = {
  [CampaignPreset.CASUAL]: 'quick',
  [CampaignPreset.STANDARD]: 'swords',
  [CampaignPreset.FULL]: 'layers',
  [CampaignPreset.CUSTOM]: 'settings',
};

const PRESET_FEATURES: Record<CampaignPreset, readonly string[]> = {
  [CampaignPreset.CASUAL]: [
    'No Turnover',
    'No Taxes',
    'Fast Healing',
    'No Maintenance',
  ],
  [CampaignPreset.STANDARD]: [
    'Turnover',
    'Salaries',
    'Faction Standing',
    'Random Events',
  ],
  [CampaignPreset.FULL]: [
    'All Systems',
    'Taxes',
    'Acquisition',
    'Food & Housing',
  ],
  [CampaignPreset.CUSTOM]: ['Manual Config', 'Default Values'],
};

export function BasicInfoStep({
  name,
  description,
  startDate,
  onNameChange,
  onDescriptionChange,
  onStartDateChange,
}: BasicInfoStepProps): React.ReactElement {
  return (
    <CampaignPanel title="Campaign Details" className="mx-auto max-w-3xl">
      <div className="space-y-6">
        <Input
          id="name"
          label="Campaign Name *"
          type="text"
          placeholder="e.g., Operation Steel Thunder"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          required
          data-testid="campaign-name-input"
        />
        <CampaignStartField value={startDate} onChange={onStartDateChange} />
        <Textarea
          id="description"
          label="Description"
          placeholder="What is this campaign about? Set the stage for your mercenary company..."
          value={description}
          onChange={(event) => onDescriptionChange(event.target.value)}
          rows={4}
          data-testid="campaign-description-input"
        />
      </div>
    </CampaignPanel>
  );
}

/** A titled step without a box: the choice cards are the boxes. */
function ChoiceStep({
  title,
  note,
  children,
}: {
  readonly title: string;
  readonly note: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="mx-auto max-w-3xl">
      <h2 className="text-text-theme-primary text-base font-semibold">
        {title}
      </h2>
      <p className="text-text-theme-secondary mt-1 mb-3 text-sm">{note}</p>
      {children}
    </div>
  );
}

export function CampaignTypeStep({
  campaignType,
  startDate,
  factionId,
  onSelectFaction,
  onSelectType,
}: CampaignTypeStepProps): React.ReactElement {
  return (
    <ChoiceStep
      title="Campaign Type"
      note="Choose the type of campaign you want to run."
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Object.values(CampaignType).map((type) => (
          <CampaignChoiceCard
            key={type}
            icon={TYPE_ICONS[type]}
            title={CAMPAIGN_TYPE_DISPLAY[type]}
            description={CAMPAIGN_TYPE_DESCRIPTIONS[type]}
            selected={campaignType === type}
            onSelect={() => onSelectType(type)}
          />
        ))}
      </div>
      <div className="mt-4 empty:hidden">
        <CampaignFactionField
          type={campaignType}
          date={campaignDateFrom(startDate)}
          value={factionId}
          onChange={onSelectFaction}
        />
      </div>
    </ChoiceStep>
  );
}

export function PresetStep({
  selectedPreset,
  onSelectPreset,
}: PresetStepProps): React.ReactElement {
  return (
    <ChoiceStep
      title="Campaign Preset"
      note="Choose a configuration preset. You can change each option later."
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {ALL_PRESETS.map((preset) => (
          <CampaignChoiceCard
            key={preset.id}
            icon={PRESET_ICONS[preset.id]}
            title={preset.name}
            description={preset.description}
            features={PRESET_FEATURES[preset.id]}
            selected={selectedPreset === preset.id}
            onSelect={() => onSelectPreset(preset.id)}
            data-testid={`template-${preset.id}`}
          />
        ))}
      </div>
    </ChoiceStep>
  );
}

export { RosterStep } from './CreateCampaignPage.RosterStep';

export function ReviewStep({
  startDate,
  name,
  description,
  campaignType,
  factionId,
  selectedPresetName,
  selectedPresetDescription,
  unitCount,
  pilotCount,
}: ReviewStepProps): React.ReactElement {
  return (
    <CampaignPanel title="Review Campaign" className="mx-auto max-w-3xl">
      <CampaignFactList
        facts={[
          { label: 'Name', value: name },
          ...(description
            ? [{ label: 'Description', value: description }]
            : []),
          {
            label: 'Campaign Type',
            value: CAMPAIGN_TYPE_DISPLAY[campaignType],
          },
          ...(factionId
            ? [{ label: 'Faction', value: campaignFactionName(factionId) }]
            : []),
          { label: 'Start Date', value: startDate },
          { label: 'Preset', value: selectedPresetName ?? 'Custom' },
          {
            label: 'Roster',
            value:
              unitCount || pilotCount
                ? `${unitCount} ${unitCount === 1 ? 'unit' : 'units'}, ${pilotCount} ${pilotCount === 1 ? 'pilot' : 'pilots'}`
                : 'No units or pilots yet',
          },
        ]}
      />
      {selectedPresetDescription && (
        <p className="text-text-theme-secondary mt-3 text-sm">
          {selectedPresetDescription}
        </p>
      )}
    </CampaignPanel>
  );
}
